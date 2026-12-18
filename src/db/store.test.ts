import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { ParsedConversationItem } from '../gemini/parser';
import { ChatStore } from './store';

describe('ChatStore IndexedDB persistence', () => {
  const store = new ChatStore();

  afterEach(async () => {
    await store.clearAll();
  });

  it('reconciles list while preserving already-indexed bodies and removing deleted chats', async () => {
    const itemA: ParsedConversationItem = {
      id: 'chat_a',
      rpcId: 'c_chat_a',
      url: 'https://gemini.google.com/app/chat_a',
      title: 'Chat A',
      pinned: false,
      hidden: false,
      updatedAt: 1760000000000,
    };
    const itemB: ParsedConversationItem = {
      id: 'chat_b',
      rpcId: 'c_chat_b',
      url: 'https://gemini.google.com/app/chat_b',
      title: 'Chat B',
      pinned: true,
      hidden: false,
      updatedAt: 1759000000000,
      gem: { id: 'gem_1' },
    };

    const initial = await store.reconcileList([itemA, itemB], new Map([['gem_1', 'Helper Gem']]));
    expect(initial).toHaveLength(2);
    expect(initial[1].gem?.name).toBe('Helper Gem');

    // Mark chat_a as indexed with a turn
    await store.putChat({
      ...initial[0],
      indexStatus: 'indexed',
      indexedAt: 1760000005000,
      turnCount: 1,
      searchBodyLower: 'cached body text',
      turns: [
        {
          id: 'r1',
          userText: 'hi',
          modelText: 'cached body text',
          userAttachments: [],
          modelImages: [],
          citations: [],
        },
      ],
    });

    // Reconcile again: chat_a unchanged timestamp (renamed title), chat_b removed remotely
    const updated = await store.reconcileList(
      [{ ...itemA, title: 'Chat A Renamed', pinned: true }],
      new Map(),
    );
    expect(updated).toHaveLength(1);
    expect(updated[0].title).toBe('Chat A Renamed');
    expect(updated[0].pinned).toBe(true);
    expect(updated[0].indexStatus).toBe('indexed');
    expect(updated[0].turns).toHaveLength(1);

    const fromDb = await store.getAllChats();
    expect(fromDb).toHaveLength(1);
  });

  it('updates pinned state and deletes chats cleanly', async () => {
    await store.reconcileList(
      [
        {
          id: 'c1',
          rpcId: 'c_c1',
          url: 'https://gemini.google.com/app/c1',
          title: 'One',
          pinned: false,
          hidden: false,
          updatedAt: 1000,
        },
      ],
      new Map(),
    );

    const pinned = await store.updatePinned(['c1'], true);
    expect(pinned[0].pinned).toBe(true);

    await store.deleteChats(['c1']);
    expect(await store.getAllChats()).toHaveLength(0);
  });

  it('prunes recently deleted unpinned chats during partial sync while preserving older chats', async () => {
    const tOld = 1700000000000;
    const tCutoff = 1750000000000;
    const tRecentDeleted = 1760000000000;
    const tRecentAlive = 1765000000000;

    await store.reconcileList(
      [
        {
          id: 'recent_alive',
          rpcId: 'c_recent_alive',
          url: 'https://gemini.google.com/app/recent_alive',
          title: 'Alive',
          pinned: false,
          hidden: false,
          updatedAt: tRecentAlive,
        },
        {
          id: 'recent_deleted',
          rpcId: 'c_recent_deleted',
          url: 'https://gemini.google.com/app/recent_deleted',
          title: 'Deleted recently',
          pinned: false,
          hidden: false,
          updatedAt: tRecentDeleted,
        },
        {
          id: 'cutoff_chat',
          rpcId: 'c_cutoff_chat',
          url: 'https://gemini.google.com/app/cutoff_chat',
          title: 'Cutoff',
          pinned: false,
          hidden: false,
          updatedAt: tCutoff,
        },
        {
          id: 'older_chat',
          rpcId: 'c_older_chat',
          url: 'https://gemini.google.com/app/older_chat',
          title: 'Older cached',
          pinned: false,
          hidden: false,
          updatedAt: tOld,
        },
      ],
      new Map(),
    );

    // Partial sync returns recent_alive and cutoff_chat (pagination stopped at cutoff_chat)
    const reconciled = await store.reconcileList(
      [
        {
          id: 'recent_alive',
          rpcId: 'c_recent_alive',
          url: 'https://gemini.google.com/app/recent_alive',
          title: 'Alive',
          pinned: false,
          hidden: false,
          updatedAt: tRecentAlive,
        },
        {
          id: 'cutoff_chat',
          rpcId: 'c_cutoff_chat',
          url: 'https://gemini.google.com/app/cutoff_chat',
          title: 'Cutoff',
          pinned: false,
          hidden: false,
          updatedAt: tCutoff,
        },
      ],
      new Map(),
      { partial: true, pinnedPartial: false },
    );

    const ids = reconciled.map((c) => c.id);
    expect(ids).toContain('recent_alive');
    expect(ids).toContain('cutoff_chat');
    expect(ids).toContain('older_chat');
    expect(ids).not.toContain('recent_deleted');
  });
});
