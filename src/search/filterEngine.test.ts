import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTER_STATE } from '../types/chat';
import { createDemoChats } from '../utils/demoData';
import { filterAndSortChats } from './filterEngine';
import { parseSearchQuery } from './queryParser';

describe('search and filter engine', () => {
  const chats = createDemoChats();

  it('parses phrases, excluded terms, and regex syntax safely', () => {
    const q = parseSearchQuery('"event bus" -wayland typescript', false);
    expect(q.includeTerms).toEqual(['event bus', 'typescript']);
    expect(q.excludeTerms).toEqual(['wayland']);

    const badRegex = parseSearchQuery('[unclosed', true);
    expect(badRegex.regexError).toBeTruthy();
  });

  it('supports full-text search with body snippets and title-only mode', () => {
    const full = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, query: 'idempotency' },
      new Set(),
    );
    expect(full.items).toHaveLength(1);
    expect(full.items[0].chat.title).toContain('microservice event bus');
    expect(full.items[0].snippet).toContain('idempotency');

    const titleOnly = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, query: 'idempotency', titleOnly: true },
      new Set(),
    );
    expect(titleOnly.items).toHaveLength(0);
  });

  it('supports -exclude negation and exact phrases', () => {
    const res = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, query: '"indexeddb" -wayland' },
      new Set(),
    );
    expect(res.items).toHaveLength(1);
    expect(res.items[0].chat.id).toBe('a1b2c3d4e5f60001');

    const excluded = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, query: '-indexeddb' },
      new Set(),
    );
    expect(excluded.items.some((i) => i.chat.id === 'a1b2c3d4e5f60001')).toBe(false);
  });

  it('supports regex search mode', () => {
    const res = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, query: '365\\s*°F', regexMode: true },
      new Set(),
    );
    expect(res.items).toHaveLength(1);
    expect(res.items[0].chat.id).toBe('a1b2c3d4e5f60002');
  });

  it('filters by pinned, length, code, images, gem, and selectedOnly', () => {
    const pinned = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, pinned: 'pinned' },
      new Set(),
    );
    expect(pinned.items.every((i) => i.chat.pinned)).toBe(true);
    expect(pinned.items.length).toBe(2);

    const singleTurn = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, length: 'single' },
      new Set(),
    );
    expect(singleTurn.items.every((i) => i.chat.turnCount === 1)).toBe(true);

    const withImages = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, hasAttachments: true },
      new Set(),
    );
    expect(withImages.items).toHaveLength(1);

    const withCode = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, hasCode: true },
      new Set(),
    );
    expect(withCode.items.length).toBeGreaterThanOrEqual(2);

    const gemOnly = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, usesGem: true, gemId: 'gem-code' },
      new Set(),
    );
    expect(gemOnly.items).toHaveLength(1);
    expect(gemOnly.items[0].chat.gem?.name).toBe('Coding Partner');

    const selected = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, selectedOnly: true },
      new Set(['a1b2c3d4e5f60002', 'a1b2c3d4e5f60005']),
    );
    expect(selected.items.map((i) => i.chat.id).sort()).toEqual([
      'a1b2c3d4e5f60002',
      'a1b2c3d4e5f60005',
    ]);
  });

  it('filters by date range presets', () => {
    const now = Date.now();
    const recent = filterAndSortChats(
      chats,
      { ...DEFAULT_FILTER_STATE, datePreset: '7d' },
      new Set(),
      now,
    );
    expect(recent.items.length).toBe(2);
  });
});
