import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatStore } from '../db/store';
import { GeminiRpcError } from '../gemini/batchexecute';
import type { GeminiClient } from '../gemini/client';
import { stripUnresolvableImages } from '../utils/sanitize';
import { SyncEngine } from './syncEngine';

describe('SyncEngine delete race & NOT_FOUND pruning', () => {
  const store = new ChatStore();

  afterEach(async () => {
    await store.clearAll();
  });

  it('prunes chats returning gRPC code 5 (NOT_FOUND) instead of marking Index error', async () => {
    await store.reconcileList(
      [
        {
          id: 'gone_chat',
          rpcId: 'c_gone_chat',
          url: 'https://gemini.google.com/app/gone_chat',
          title: 'Deleted Elsewhere',
          pinned: false,
          hidden: false,
          updatedAt: 1760000000000,
        },
      ],
      new Map(),
    );

    const mockClient = {
      ensureSession: vi.fn().mockResolvedValue({}),
      listAllConversations: vi.fn().mockResolvedValue({
        items: [],
        partial: true,
        pinnedPartial: false,
      }),
      listGems: vi.fn().mockResolvedValue(new Map()),
      hydrateChat: vi
        .fn()
        .mockRejectedValue(
          new GeminiRpcError('hNvQHb', 'Gemini RPC returned error code 5 (1167)', {
            code: 5,
            bardCode: 1167,
          }),
        ),
    } as unknown as GeminiClient;

    const removed: string[] = [];
    const engine = new SyncEngine(mockClient, store, {
      onStatus: () => {},
      onChatsUpdated: () => {},
      onChatHydrated: () => {},
      onChatRemoved: (id) => removed.push(id),
    });

    await engine.startSync();
    expect(removed).toEqual(['gone_chat']);
    expect(await store.getAllChats()).toHaveLength(0);
  });

  it('does not resurrect a chat deleted while hydrateChat is in flight', async () => {
    await store.reconcileList(
      [
        {
          id: 'inflight_chat',
          rpcId: 'c_inflight_chat',
          url: 'https://gemini.google.com/app/inflight_chat',
          title: 'In Flight',
          pinned: false,
          hidden: false,
          updatedAt: 1760000000000,
        },
      ],
      new Map(),
    );

    let rejectHydrate!: (err: Error) => void;
    const hydratePromise = new Promise<never>((_resolve, reject) => {
      rejectHydrate = reject;
    });

    const mockClient = {
      hydrateChat: vi.fn().mockReturnValue(hydratePromise),
    } as unknown as GeminiClient;

    const engine = new SyncEngine(mockClient, store, {
      onStatus: () => {},
      onChatsUpdated: () => {},
      onChatHydrated: () => {},
    });

    await engine.loadCached();
    const resumePromise = engine.resume();

    // Wait a tick for hydrateChat to be called, then delete locally
    await Promise.resolve();
    await Promise.resolve();
    engine.markDeleted(['inflight_chat']);
    await store.deleteChats(['inflight_chat']);
    engine.syncExternalUpdate([]);

    rejectHydrate(new GeminiRpcError('hNvQHb', 'Gemini RPC returned error code 13', { code: 13 }));
    await resumePromise;

    expect(await store.getAllChats()).toHaveLength(0);
  });

  it('stops early on incremental refresh when top page matches local cache', async () => {
    const tNew = 1765000000000;
    const tOld = 1750000000000;
    await store.reconcileList(
      [
        {
          id: 'recent_1',
          rpcId: 'c_recent_1',
          url: 'https://gemini.google.com/app/recent_1',
          title: 'Recent One',
          pinned: false,
          hidden: false,
          updatedAt: tNew,
        },
        {
          id: 'older_1',
          rpcId: 'c_older_1',
          url: 'https://gemini.google.com/app/older_1',
          title: 'Older One',
          pinned: false,
          hidden: false,
          updatedAt: tOld,
        },
      ],
      new Map(),
    );
    await store.setMeta('hasCompletedFullListSync', true);
    // Mark both indexed so runIndexingQueue does not call hydrateChat
    for (const c of await store.getAllChats()) {
      await store.putChat({ ...c, indexStatus: 'indexed', indexedAt: tNew });
    }

    let shouldStopResult: boolean | undefined;
    const mockClient = {
      ensureSession: vi.fn().mockResolvedValue({}),
      listAllConversations: vi.fn().mockImplementation(async (opts) => {
        const page0 = [
          {
            id: 'recent_1',
            rpcId: 'c_recent_1',
            url: 'https://gemini.google.com/app/recent_1',
            title: 'Recent One',
            pinned: false,
            hidden: false,
            updatedAt: tNew,
          },
        ];
        shouldStopResult = opts?.shouldStopAfterPage?.(page0, page0);
        return {
          items: page0,
          partial: true,
          pinnedPartial: false,
          stoppedEarly: Boolean(shouldStopResult),
        };
      }),
      listGems: vi.fn().mockResolvedValue(new Map()),
      hydrateChat: vi.fn(),
    } as unknown as GeminiClient;

    const statuses: Array<{ warning?: string }> = [];
    const engine = new SyncEngine(mockClient, store, {
      onStatus: (s) => statuses.push({ warning: s.warning }),
      onChatsUpdated: () => {},
      onChatHydrated: () => {},
    });

    await engine.startSync();
    expect(shouldStopResult).toBe(true);
    expect(statuses.every((s) => !s.warning)).toBe(true);
    expect((await store.getAllChats()).map((c) => c.id).sort()).toEqual(['older_1', 'recent_1']);
  });

  it('persists truncation warning across reloads and forces full sync after deletions', async () => {
    const tNew = 1765000000000;
    const tMid = 1760000000000;
    const tOld = 1750000000000;

    // 1) Initial full sync hits Gemini deep-cursor pagination cutoff (partial: true, stoppedEarly: false)
    const firstClient = {
      ensureSession: vi.fn().mockResolvedValue({}),
      listAllConversations: vi.fn().mockResolvedValue({
        items: [
          {
            id: 'recent_1',
            rpcId: 'c_recent_1',
            url: 'https://gemini.google.com/app/recent_1',
            title: 'Recent One',
            pinned: false,
            hidden: false,
            updatedAt: tNew,
          },
          {
            id: 'mid_1',
            rpcId: 'c_mid_1',
            url: 'https://gemini.google.com/app/mid_1',
            title: 'Mid One',
            pinned: false,
            hidden: false,
            updatedAt: tMid,
          },
        ],
        partial: true,
        pinnedPartial: false,
        stoppedEarly: false,
        warning: 'Loaded 2 most recent chats before Gemini stopped pagination.',
      }),
      listGems: vi.fn().mockResolvedValue(new Map()),
      hydrateChat: vi.fn().mockImplementation(async (chat) => ({
        ...chat,
        indexStatus: 'indexed',
        indexedAt: tNew,
        turns: [],
      })),
    } as unknown as GeminiClient;

    const engine1 = new SyncEngine(firstClient, store, {
      onStatus: () => {},
      onChatsUpdated: () => {},
      onChatHydrated: () => {},
    });

    await engine1.startSync();
    expect(await store.getMeta<boolean>('hasCompletedFullListSync')).toBe(false);
    expect(await store.getMeta<boolean>('listTruncated')).toBe(true);
    expect(engine1.getStatus().listTruncated).toBe(true);
    expect(engine1.getStatus().warning).toContain('stopped pagination');

    // 2) Reopen (new SyncEngine): loadCached restores warning, incremental refresh preserves it
    let incrementalReceivedCallback = false;
    const secondClient = {
      ensureSession: vi.fn().mockResolvedValue({}),
      listAllConversations: vi.fn().mockImplementation(async (opts) => {
        incrementalReceivedCallback = typeof opts?.shouldStopAfterPage === 'function';
        const page0 = [
          {
            id: 'recent_1',
            rpcId: 'c_recent_1',
            url: 'https://gemini.google.com/app/recent_1',
            title: 'Recent One',
            pinned: false,
            hidden: false,
            updatedAt: tNew,
          },
        ];
        const stopped = Boolean(opts?.shouldStopAfterPage?.(page0, page0));
        return {
          items: page0,
          partial: true,
          pinnedPartial: false,
          stoppedEarly: stopped,
        };
      }),
      listGems: vi.fn().mockResolvedValue(new Map()),
      hydrateChat: vi.fn(),
    } as unknown as GeminiClient;

    const engine2 = new SyncEngine(secondClient, store, {
      onStatus: () => {},
      onChatsUpdated: () => {},
      onChatHydrated: () => {},
    });

    await engine2.loadCached();
    expect(engine2.getStatus().listTruncated).toBe(true);
    expect(engine2.getStatus().warning).toContain('stopped pagination');

    await engine2.startSync();
    expect(incrementalReceivedCallback).toBe(true);
    expect(engine2.getStatus().listTruncated).toBe(true);
    expect(engine2.getStatus().warning).toContain('stopped pagination');

    // 3) User deletes mid_1 while truncated -> markPendingFullListSync forces full sync on next sync
    engine2.markDeleted(['mid_1']);
    await store.deleteChats(['mid_1']);
    await engine2.markPendingFullListSync();

    let postDeleteUsedCallback = true;
    const thirdClient = {
      ensureSession: vi.fn().mockResolvedValue({}),
      listAllConversations: vi.fn().mockImplementation(async (opts) => {
        postDeleteUsedCallback = typeof opts?.shouldStopAfterPage === 'function';
        return {
          items: [
            {
              id: 'recent_1',
              rpcId: 'c_recent_1',
              url: 'https://gemini.google.com/app/recent_1',
              title: 'Recent One',
              pinned: false,
              hidden: false,
              updatedAt: tNew,
            },
            {
              id: 'mid_1', // Simulate brief server eventual consistency for just-deleted chat
              rpcId: 'c_mid_1',
              url: 'https://gemini.google.com/app/mid_1',
              title: 'Mid One',
              pinned: false,
              hidden: false,
              updatedAt: tMid,
            },
            {
              id: 'older_discovered',
              rpcId: 'c_older_discovered',
              url: 'https://gemini.google.com/app/older_discovered',
              title: 'Older Discovered Chat',
              pinned: false,
              hidden: false,
              updatedAt: tOld,
            },
          ],
          partial: false,
          pinnedPartial: false,
          stoppedEarly: false,
        };
      }),
      listGems: vi.fn().mockResolvedValue(new Map()),
      hydrateChat: vi.fn().mockImplementation(async (chat) => ({
        ...chat,
        indexStatus: 'indexed',
        indexedAt: tNew,
        turns: [],
      })),
    } as unknown as GeminiClient;

    const engine3 = new SyncEngine(thirdClient, store, {
      onStatus: () => {},
      onChatsUpdated: () => {},
      onChatHydrated: () => {},
    });
    engine3.markDeleted(['mid_1']);

    await engine3.startSync();
    expect(postDeleteUsedCallback).toBe(false);
    expect(engine3.getStatus().listTruncated).toBe(false);
    expect(engine3.getStatus().warning).toBeUndefined();
    expect(await store.getMeta<boolean>('hasCompletedFullListSync')).toBe(true);
    expect(await store.getMeta<boolean>('listTruncated')).toBe(false);
    expect((await store.getAllChats()).map((c) => c.id).sort()).toEqual([
      'older_discovered',
      'recent_1',
    ]);
  });

  it('strips unresolved image_agent_tag and non-Google image tags before rendering', () => {
    const html =
      '<p>Before</p>' +
      '<Image alt="Kidney" caption="Cross-section" src="image_agent_tag_5787605866652934155"/>' +
      '<Image src="https://cdn.example.com/tracker.png" alt="Third-party"/>' +
      '<Image src="https://lh3.googleusercontent.com/ok.png" alt="OK"/>';
    const cleaned = stripUnresolvableImages(html);
    expect(cleaned).not.toContain('image_agent_tag_5787605866652934155');
    expect(cleaned).not.toContain('cdn.example.com');
    expect(cleaned).toContain('[Image: Cross-section]');
    expect(cleaned).toContain('[Image: Third-party]');
    expect(cleaned).toContain('<img src="https://lh3.googleusercontent.com/ok.png" alt="OK"/>');
  });
});
