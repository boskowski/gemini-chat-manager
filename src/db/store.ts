import type { ParsedConversationItem } from '../gemini/parser';
import type { ChatRecord } from '../types/chat';

const DB_NAME = 'gemini-chat-manager-db';
const DB_VERSION = 1;
const STORE_CHATS = 'chats';
const STORE_META = 'meta';

interface MetaEntry {
  key: string;
  value: unknown;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CHATS)) {
        const chats = db.createObjectStore(STORE_CHATS, { keyPath: 'id' });
        chats.createIndex('updatedAt', 'updatedAt', { unique: false });
        chats.createIndex('indexStatus', 'indexStatus', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function txPromise(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export class ChatStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase();
    }
    return this.dbPromise;
  }

  async getAllChats(): Promise<ChatRecord[]> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_CHATS, 'readonly');
    const store = tx.objectStore(STORE_CHATS);
    const records = await reqPromise(store.getAll());
    await txPromise(tx);
    return records as ChatRecord[];
  }

  async putChat(chat: ChatRecord): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    tx.objectStore(STORE_CHATS).put(chat);
    await txPromise(tx);
  }

  async putChats(chats: ChatRecord[]): Promise<void> {
    if (chats.length === 0) return;
    const db = await this.getDb();
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    const store = tx.objectStore(STORE_CHATS);
    for (const chat of chats) {
      store.put(chat);
    }
    await txPromise(tx);
  }

  async deleteChats(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await this.getDb();
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    const store = tx.objectStore(STORE_CHATS);
    for (const id of ids) {
      store.delete(id);
    }
    await txPromise(tx);
  }

  async updatePinned(ids: string[], pinned: boolean): Promise<ChatRecord[]> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    const store = tx.objectStore(STORE_CHATS);
    const updated: ChatRecord[] = [];

    for (const id of ids) {
      const existing = (await reqPromise(store.get(id))) as ChatRecord | undefined;
      if (existing) {
        const next: ChatRecord = { ...existing, pinned };
        store.put(next);
        updated.push(next);
      }
    }
    await txPromise(tx);
    return updated;
  }

  /**
   * Reconciles the remote conversation list against IndexedDB:
   * - Preserves cached message turns if updatedAt did not advance.
   * - Marks new or updated chats as 'metadata_only' for stage-2 indexing.
   * - Removes chats that were deleted remotely.
   */
  async reconcileList(
    remoteItems: ParsedConversationItem[],
    gemNames: Map<string, string>,
    options?: { partial?: boolean; pinnedPartial?: boolean },
  ): Promise<ChatRecord[]> {
    const existingList = await this.getAllChats();
    const existingById = new Map(existingList.map((c) => [c.id, c]));
    const remoteIds = new Set(remoteItems.map((r) => r.id));

    const now = Date.now();
    const nextRecords: ChatRecord[] = [];

    remoteItems.forEach((item, index) => {
      const prev = existingById.get(item.id);
      const resolvedGem = item.gem
        ? {
            id: item.gem.id,
            name: item.gem.name ?? gemNames.get(item.gem.id) ?? prev?.gem?.name,
          }
        : undefined;

      // Fallback timestamp preserves list ordering when Gemini omits a timestamp
      const effectiveUpdatedAt =
        item.updatedAt ?? prev?.updatedAt ?? now - index * 1000;

      const remoteAdvanced =
        prev !== undefined &&
        item.updatedAt !== undefined &&
        prev.indexedAt !== undefined &&
        item.updatedAt > prev.updatedAt + 2000;

      if (prev && prev.indexStatus === 'indexed' && !remoteAdvanced) {
        nextRecords.push({
          ...prev,
          title: item.title,
          pinned: item.pinned,
          hidden: item.hidden,
          gem: resolvedGem,
          updatedAt: Math.max(prev.updatedAt, effectiveUpdatedAt),
          listOrder: index,
        });
      } else {
        nextRecords.push({
          id: item.id,
          rpcId: item.rpcId,
          url: item.url,
          title: item.title,
          pinned: item.pinned,
          hidden: item.hidden,
          gem: resolvedGem,
          createdAt: prev?.createdAt ?? effectiveUpdatedAt,
          updatedAt: effectiveUpdatedAt,
          listOrder: index,
          indexStatus: 'metadata_only',
          indexedAt: prev?.indexedAt,
          indexError: undefined,
          turns: prev?.turns ?? [],
          turnCount: prev?.turnCount ?? 0,
          wordCount: prev?.wordCount ?? 0,
          charCount: prev?.charCount ?? item.title.length,
          hasCodeBlocks: prev?.hasCodeBlocks ?? false,
          hasAttachments: prev?.hasAttachments ?? false,
          hasThinking: prev?.hasThinking ?? false,
          searchBodyLower: prev?.searchBodyLower ?? '',
        });
      }
    });

    // On partial list syncs, preserve previously cached older chats beyond the pagination cutoff,
    // but still prune unpinned local chats strictly newer than the oldest fetched recent chat
    // (because MaZiqc returns recent chats newest-first, so missing newer chats were deleted).
    const preservedOlder: ChatRecord[] = [];
    const removedIds: string[] = [];

    if (options?.partial) {
      let oldestRecentTs: number | undefined;
      for (const item of remoteItems) {
        if (!item.pinned && item.updatedAt !== undefined) {
          if (oldestRecentTs === undefined || item.updatedAt < oldestRecentTs) {
            oldestRecentTs = item.updatedAt;
          }
        }
      }

      const CUTOFF_MARGIN_MS = 60_000;
      let nextOrder = nextRecords.length;
      for (const existing of existingList) {
        if (!remoteIds.has(existing.id)) {
          const definitelyDeletedRecent =
            !options.pinnedPartial &&
            !existing.pinned &&
            oldestRecentTs !== undefined &&
            existing.updatedAt > oldestRecentTs + CUTOFF_MARGIN_MS;

          if (definitelyDeletedRecent) {
            removedIds.push(existing.id);
          } else {
            preservedOlder.push({ ...existing, listOrder: nextOrder++ });
          }
        }
      }
    } else {
      for (const existing of existingList) {
        if (!remoteIds.has(existing.id)) {
          removedIds.push(existing.id);
        }
      }
    }

    const db = await this.getDb();
    const tx = db.transaction([STORE_CHATS, STORE_META], 'readwrite');
    const chatStore = tx.objectStore(STORE_CHATS);
    const metaStore = tx.objectStore(STORE_META);

    for (const id of removedIds) {
      chatStore.delete(id);
    }
    for (const rec of nextRecords) {
      chatStore.put(rec);
    }
    metaStore.put({ key: 'lastListSyncAt', value: now } satisfies MetaEntry);
    await txPromise(tx);

    return [...nextRecords, ...preservedOlder];
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_META, 'readonly');
    const res = (await reqPromise(tx.objectStore(STORE_META).get(key))) as
      | MetaEntry
      | undefined;
    await txPromise(tx);
    return res?.value as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key, value } satisfies MetaEntry);
    await txPromise(tx);
  }

  async resetIndexStatuses(): Promise<ChatRecord[]> {
    const all = await this.getAllChats();
    const reset = all.map((c) => ({
      ...c,
      indexStatus: 'metadata_only' as const,
      indexError: undefined,
    }));
    await this.putChats(reset);
    return reset;
  }

  async clearAll(): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction([STORE_CHATS, STORE_META], 'readwrite');
    tx.objectStore(STORE_CHATS).clear();
    tx.objectStore(STORE_META).clear();
    await txPromise(tx);
  }

  async close(): Promise<void> {
    if (this.dbPromise) {
      const db = await this.dbPromise;
      db.close();
      this.dbPromise = null;
    }
  }
}
