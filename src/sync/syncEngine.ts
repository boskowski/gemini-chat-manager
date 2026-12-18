import type { ChatStore } from '../db/store';
import { GeminiAuthError, GeminiRpcError } from '../gemini/batchexecute';
import type { GeminiClient } from '../gemini/client';
import type { ChatRecord, SyncStatus } from '../types/chat';

export interface SyncCallbacks {
  onStatus: (status: SyncStatus) => void;
  onChatsUpdated: (chats: ChatRecord[]) => void;
  onChatHydrated: (chat: ChatRecord) => void;
  onChatRemoved?: (chatId: string) => void;
}

const INDEX_CONCURRENCY = 4;

/**
 * Two-stage sync engine:
 * Stage 1: Fetch full conversation list + Gems metadata and reconcile with IndexedDB.
 * Stage 2: Concurrently fetch & index unindexed chat bodies in the background while tab is open.
 */
export class SyncEngine {
  private readonly client: GeminiClient;
  private readonly store: ChatStore;
  private readonly callbacks: SyncCallbacks;

  private abortController: AbortController | null = null;
  private paused = false;
  private running = false;
  private currentChats: ChatRecord[] = [];
  private deletedIds = new Set<string>();
  private status: SyncStatus = {
    phase: 'idle',
    totalChats: 0,
    indexedChats: 0,
    failedChats: 0,
  };

  constructor(client: GeminiClient, store: ChatStore, callbacks: SyncCallbacks) {
    this.client = client;
    this.store = store;
    this.callbacks = callbacks;
  }

  getStatus(): SyncStatus {
    return { ...this.status };
  }

  isPaused(): boolean {
    return this.paused;
  }

  isRunning(): boolean {
    return this.running;
  }

  markDeleted(ids: string[]): void {
    for (const id of ids) {
      this.deletedIds.add(id);
    }
  }

  async markPendingFullListSync(): Promise<void> {
    await this.store.setMeta('pendingFullListSync', true);
  }

  private emitStatus(patch: Partial<SyncStatus>): void {
    const totalChats = this.currentChats.length;
    const indexedChats = this.currentChats.filter((c) => c.indexStatus === 'indexed').length;
    const failedChats = this.currentChats.filter((c) => c.indexStatus === 'error').length;
    this.status = {
      ...this.status,
      totalChats,
      indexedChats,
      failedChats,
      ...patch,
    };
    this.callbacks.onStatus({ ...this.status });
  }

  async loadCached(): Promise<ChatRecord[]> {
    const cached = await this.store.getAllChats();
    const lastListSyncAt = await this.store.getMeta<number>('lastListSyncAt');
    const listTruncated = (await this.store.getMeta<boolean>('listTruncated')) === true;
    const listTruncatedWarning = await this.store.getMeta<string>('listTruncatedWarning');
    this.currentChats = cached;
    this.emitStatus({
      phase: 'idle',
      lastListSyncAt,
      listTruncated,
      warning: listTruncated ? listTruncatedWarning : undefined,
      error: undefined,
      message: undefined,
    });
    this.callbacks.onChatsUpdated(cached);
    return cached;
  }

  /**
   * Starts a two-stage sync (or restarts if already running).
   * Uses fast incremental pagination when a prior list sync already populated IndexedDB,
   * unless `fullSync`, `forceFullReindex`, or a pending post-delete full sync is required.
   */
  async startSync(options?: {
    forceFullReindex?: boolean;
    fullSync?: boolean;
  }): Promise<void> {
    this.stop();
    this.paused = false;
    this.running = true;
    const controller = new AbortController();
    this.abortController = controller;
    const { signal } = controller;

    try {
      this.emitStatus({
        phase: 'authenticating',
        message: 'Connecting to Gemini session…',
        error: undefined,
      });

      await this.client.ensureSession(true, signal);

      const cachedBefore = await this.store.getAllChats();
      const hasCompletedFullListSync =
        (await this.store.getMeta<boolean>('hasCompletedFullListSync')) === true;
      const prevTruncated = (await this.store.getMeta<boolean>('listTruncated')) === true;
      const prevTruncatedWarning = await this.store.getMeta<string>('listTruncatedWarning');
      const pendingFullListSync =
        (await this.store.getMeta<boolean>('pendingFullListSync')) === true;

      const hasPriorList =
        hasCompletedFullListSync || prevTruncated || cachedBefore.length >= 100;
      const useIncremental =
        !options?.fullSync &&
        !options?.forceFullReindex &&
        !pendingFullListSync &&
        hasPriorList &&
        cachedBefore.length > 0;

      const existingById = new Map(cachedBefore.map((c) => [c.id, c]));
      const existingUnpinned = cachedBefore.filter((c) => !c.pinned);

      this.emitStatus({
        phase: 'listing',
        message: useIncremental ? 'Checking for new chats…' : 'Fetching full chat list…',
      });

      const [listResult, gemNames] = await Promise.all([
        this.client.listAllConversations({
          signal,
          onPage: (count) => {
            this.emitStatus({
              phase: 'listing',
              message: useIncremental
                ? `Checking recent chats (${count} checked)…`
                : `Fetching chat list (${count} found)…`,
            });
          },
          shouldStopAfterPage: useIncremental
            ? (pageItems, allSoFar) => {
                if (pageItems.length === 0) return false;

                let pageMinTs = Infinity;
                let pageMaxTs = -Infinity;
                for (const item of pageItems) {
                  const prev = existingById.get(item.id);
                  if (!prev) return false;
                  if (prev.title !== item.title || prev.pinned !== item.pinned) return false;
                  if (item.updatedAt !== undefined) {
                    if (item.updatedAt > prev.updatedAt + 2000) return false;
                    if (item.updatedAt < pageMinTs) pageMinTs = item.updatedAt;
                    if (item.updatedAt > pageMaxTs) pageMaxTs = item.updatedAt;
                  }
                }
                if (!Number.isFinite(pageMinTs)) return false;

                // Ensure we actually have older cached chats beyond this page
                const hasOlderCached = existingUnpinned.some((c) => c.updatedAt < pageMinTs);
                if (!hasOlderCached) return false;

                // If any cached unpinned chat inside this page's time window is missing,
                // keep going one more page to catch adjacent remote deletions.
                const seenSoFar = new Set(allSoFar.map((i) => i.id));
                const missingInWindow = existingUnpinned.some(
                  (c) =>
                    !seenSoFar.has(c.id) &&
                    c.updatedAt > pageMinTs + 60_000 &&
                    c.updatedAt <= pageMaxTs,
                );
                return !missingInWindow;
              }
            : undefined,
        }),
        this.client.listGems(signal),
      ]);

      let nextTruncated: boolean;
      let nextWarning: string | undefined;

      if (!listResult.partial) {
        // Reached the true end of Gemini's conversation list
        await this.store.setMeta('hasCompletedFullListSync', true);
        await this.store.setMeta('listTruncated', false);
        await this.store.setMeta('listTruncatedWarning', undefined);
        await this.store.setMeta('pendingFullListSync', false);
        nextTruncated = false;
        nextWarning = undefined;
      } else if (!listResult.stoppedEarly) {
        // Pagination was cut off by Gemini (e.g. deep-cursor gRPC 13 deadline)
        await this.store.setMeta('hasCompletedFullListSync', false);
        await this.store.setMeta('listTruncated', true);
        await this.store.setMeta('listTruncatedWarning', listResult.warning);
        await this.store.setMeta('pendingFullListSync', false);
        nextTruncated = true;
        nextWarning = listResult.warning;
      } else {
        // Clean incremental stop: preserve any prior truncation flag and warning
        nextTruncated = prevTruncated;
        nextWarning = prevTruncated ? prevTruncatedWarning : undefined;
      }

      if (options?.forceFullReindex) {
        await this.store.resetIndexStatuses();
      }

      const remoteItems = listResult.items.filter((item) => !this.deletedIds.has(item.id));
      const reconciled = await this.store.reconcileList(remoteItems, gemNames, {
        partial: listResult.partial,
        pinnedPartial: listResult.pinnedPartial,
      });
      this.currentChats = reconciled.filter((c) => !this.deletedIds.has(c.id));
      const lastListSyncAt = Date.now();
      this.callbacks.onChatsUpdated(this.currentChats);

      this.emitStatus({
        listTruncated: nextTruncated,
        warning: nextWarning,
      });

      await this.runIndexingQueue(signal, lastListSyncAt);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (this.paused) {
          this.emitStatus({ phase: 'paused', message: 'Indexing paused' });
        } else {
          this.emitStatus({ phase: 'idle', message: undefined });
        }
        return;
      }
      if (err instanceof GeminiAuthError) {
        this.emitStatus({
          phase: 'signed_out',
          message: err.message,
          error: err.message,
        });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Sync failed';
      this.emitStatus({
        phase: 'error',
        message: msg,
        error: msg,
      });
    } finally {
      this.running = false;
    }
  }

  pause(): void {
    if (!this.running) return;
    this.paused = true;
    this.abortController?.abort();
    this.emitStatus({ phase: 'paused', message: 'Indexing paused' });
  }

  async resume(): Promise<void> {
    if (this.running) return;
    this.paused = false;
    this.running = true;
    const controller = new AbortController();
    this.abortController = controller;
    const { signal } = controller;

    try {
      const cached = await this.store.getAllChats();
      this.currentChats = cached;
      await this.runIndexingQueue(signal, this.status.lastListSyncAt);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (this.paused) {
          this.emitStatus({ phase: 'paused', message: 'Indexing paused' });
        }
        return;
      }
      if (err instanceof GeminiAuthError) {
        this.emitStatus({ phase: 'signed_out', message: err.message, error: err.message });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Indexing failed';
      this.emitStatus({ phase: 'error', message: msg, error: msg });
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    this.paused = false;
    this.abortController?.abort();
    this.abortController = null;
    this.running = false;
  }

  /**
   * Immediately fetches a single chat on demand (e.g., when user clicks a metadata-only row
   * to preview or exports before background indexing reaches it).
   */
  async ensureHydrated(chat: ChatRecord, signal?: AbortSignal): Promise<ChatRecord> {
    if (chat.indexStatus === 'indexed' && chat.turns.length > 0) {
      return chat;
    }
    try {
      const hydrated = await this.client.hydrateChat(chat, signal);
      if (this.deletedIds.has(hydrated.id)) {
        return hydrated;
      }
      await this.store.putChat(hydrated);
      const idx = this.currentChats.findIndex((c) => c.id === hydrated.id);
      if (idx !== -1) {
        this.currentChats[idx] = hydrated;
      }
      this.callbacks.onChatHydrated(hydrated);
      this.emitStatus({});
      return hydrated;
    } catch (err) {
      if (err instanceof GeminiRpcError && err.code === 5) {
        await this.removeMissingChat(chat.id);
      }
      throw err;
    }
  }

  private async removeMissingChat(chatId: string): Promise<void> {
    this.deletedIds.add(chatId);
    await this.store.deleteChats([chatId]);
    this.currentChats = this.currentChats.filter((c) => c.id !== chatId);
    this.callbacks.onChatRemoved?.(chatId);
    this.emitStatus({});
  }

  syncExternalUpdate(chats: ChatRecord[]): void {
    this.currentChats = chats;
    this.emitStatus({});
  }

  private async runIndexingQueue(signal: AbortSignal, lastListSyncAt?: number): Promise<void> {
    const pending = this.currentChats
      .filter((c) => c.indexStatus !== 'indexed')
      .sort((a, b) => a.listOrder - b.listOrder);

    if (pending.length === 0) {
      this.emitStatus({
        phase: 'idle',
        lastListSyncAt,
        message: 'All chats indexed',
        error: undefined,
      });
      return;
    }

    this.emitStatus({
      phase: 'indexing',
      lastListSyncAt,
      message: `Indexing chat content (${this.currentChats.length - pending.length}/${this.currentChats.length})…`,
    });

    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < pending.length) {
        if (signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        const target = pending[cursor++];
        // Skip if already hydrated on-demand while queued
        const current = this.currentChats.find((c) => c.id === target.id);
        if (!current || current.indexStatus === 'indexed') {
          continue;
        }

        try {
          const hydrated = await this.client.hydrateChat(current, signal);
          // Do not resurrect a chat that was deleted while hydrateChat was in flight
          if (
            this.deletedIds.has(hydrated.id) ||
            !this.currentChats.some((c) => c.id === hydrated.id)
          ) {
            continue;
          }
          await this.store.putChat(hydrated);
          const idx = this.currentChats.findIndex((c) => c.id === hydrated.id);
          if (idx !== -1) {
            this.currentChats[idx] = hydrated;
          }
          this.callbacks.onChatHydrated(hydrated);
          const doneCount = this.currentChats.filter((c) => c.indexStatus === 'indexed').length;
          this.emitStatus({
            phase: 'indexing',
            message: `Indexing chat content (${doneCount}/${this.currentChats.length})…`,
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw err;
          }
          if (err instanceof GeminiAuthError) {
            throw err;
          }
          if (
            this.deletedIds.has(current.id) ||
            !this.currentChats.some((c) => c.id === current.id)
          ) {
            continue;
          }
          // gRPC code 5 (NOT_FOUND): conversation no longer exists on Gemini — prune from cache
          if (err instanceof GeminiRpcError && err.code === 5) {
            await this.removeMissingChat(current.id);
            continue;
          }
          const errored: ChatRecord = {
            ...current,
            indexStatus: 'error',
            indexError: err instanceof Error ? err.message : 'Failed to load turns',
          };
          await this.store.putChat(errored);
          const idx = this.currentChats.findIndex((c) => c.id === errored.id);
          if (idx !== -1) {
            this.currentChats[idx] = errored;
          }
          this.callbacks.onChatHydrated(errored);
          this.emitStatus({});
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(INDEX_CONCURRENCY, pending.length) },
      () => worker(),
    );
    await Promise.all(workers);

    this.emitStatus({
      phase: 'idle',
      lastListSyncAt,
      message: 'All chats indexed',
      error: undefined,
    });
  }
}
