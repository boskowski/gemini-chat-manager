import type { ChatRecord, FilterState, LengthFilter } from '../types/chat';
import { buildHighlightRegex, parseSearchQuery, type ParsedQuery } from './queryParser';

export interface FilteredChatItem {
  chat: ChatRecord;
  snippet?: string;
  matchedInTitle: boolean;
  matchedInBody: boolean;
}

export interface FilterResult {
  items: FilteredChatItem[];
  parsedQuery: ParsedQuery;
  highlightRegex: RegExp | null;
}

function getDateBounds(filter: FilterState, nowMs: number): { fromMs?: number; toMs?: number } {
  const DAY = 24 * 60 * 60 * 1000;
  switch (filter.datePreset) {
    case '7d':
      return { fromMs: nowMs - 7 * DAY };
    case '30d':
      return { fromMs: nowMs - 30 * DAY };
    case '90d':
      return { fromMs: nowMs - 90 * DAY };
    case '365d':
      return { fromMs: nowMs - 365 * DAY };
    case 'custom': {
      let fromMs: number | undefined;
      let toMs: number | undefined;
      if (filter.dateFrom) {
        const d = new Date(`${filter.dateFrom}T00:00:00`);
        if (!Number.isNaN(d.getTime())) fromMs = d.getTime();
      }
      if (filter.dateTo) {
        const d = new Date(`${filter.dateTo}T23:59:59.999`);
        if (!Number.isNaN(d.getTime())) toMs = d.getTime();
      }
      return { fromMs, toMs };
    }
    default:
      return {};
  }
}

function matchesLength(turnCount: number, length: LengthFilter, isIndexed: boolean): boolean {
  if (length === 'all') return true;
  // Unindexed chats don't know their turn count yet; hide them when a specific length filter is active
  if (!isIndexed && turnCount === 0) return false;
  switch (length) {
    case 'single':
      return turnCount <= 1;
    case 'short':
      return turnCount >= 2 && turnCount <= 4;
    case 'medium':
      return turnCount >= 5 && turnCount <= 15;
    case 'long':
      return turnCount >= 16;
  }
}

function extractBodySnippet(chat: ChatRecord, highlightRegex: RegExp | null): string | undefined {
  if (!highlightRegex || chat.turns.length === 0) return undefined;

  for (const turn of chat.turns) {
    for (const source of [turn.userText, turn.modelText]) {
      if (!source) continue;
      highlightRegex.lastIndex = 0;
      const m = highlightRegex.exec(source);
      if (m && m.index !== undefined) {
        const start = Math.max(0, m.index - 55);
        const end = Math.min(source.length, m.index + m[0].length + 95);
        const rawSlice = source.slice(start, end).replace(/\s+/g, ' ').trim();
        const prefix = start > 0 ? '…' : '';
        const suffix = end < source.length ? '…' : '';
        return `${prefix}${rawSlice}${suffix}`;
      }
    }
  }
  return undefined;
}

function matchesQuery(
  chat: ChatRecord,
  parsed: ParsedQuery,
  titleOnly: boolean,
  highlightRegex: RegExp | null,
): { matched: boolean; matchedInTitle: boolean; matchedInBody: boolean; snippet?: string } {
  if (parsed.isEmpty || parsed.regexError) {
    return { matched: true, matchedInTitle: false, matchedInBody: false };
  }

  const titleLower = chat.title.toLowerCase();
  const bodyLower = titleOnly ? '' : chat.searchBodyLower;

  if (parsed.regexMode && parsed.regex) {
    const testTitle = new RegExp(parsed.regex.source, 'i').test(chat.title);
    const testBody = titleOnly
      ? false
      : new RegExp(parsed.regex.source, 'i').test(chat.searchBodyLower);
    if (!testTitle && !testBody) {
      return { matched: false, matchedInTitle: false, matchedInBody: false };
    }
    return {
      matched: true,
      matchedInTitle: testTitle,
      matchedInBody: testBody,
      snippet: testBody ? extractBodySnippet(chat, highlightRegex) : undefined,
    };
  }

  // Standard mode: ALL excludeTerms must be absent from searched haystack
  const combined = titleOnly ? titleLower : `${titleLower}\n${bodyLower}`;
  for (const ex of parsed.excludeTerms) {
    if (combined.includes(ex)) {
      return { matched: false, matchedInTitle: false, matchedInBody: false };
    }
  }

  // Standard mode: ALL includeTerms must be present
  let matchedInTitle = false;
  let matchedInBody = false;

  for (const term of parsed.includeTerms) {
    const inTitle = titleLower.includes(term);
    const inBody = !titleOnly && bodyLower.includes(term);
    if (!inTitle && !inBody) {
      return { matched: false, matchedInTitle: false, matchedInBody: false };
    }
    if (inTitle) matchedInTitle = true;
    if (inBody) matchedInBody = true;
  }

  return {
    matched: true,
    matchedInTitle,
    matchedInBody,
    snippet: matchedInBody ? extractBodySnippet(chat, highlightRegex) : undefined,
  };
}

export function filterAndSortChats(
  chats: ChatRecord[],
  filter: FilterState,
  selectedIds: ReadonlySet<string>,
  nowMs = Date.now(),
): FilterResult {
  const parsedQuery = parseSearchQuery(filter.query, filter.regexMode);
  const highlightRegex = buildHighlightRegex(parsedQuery);
  const { fromMs, toMs } = getDateBounds(filter, nowMs);

  const matched: FilteredChatItem[] = [];

  for (const chat of chats) {
    if (filter.selectedOnly && !selectedIds.has(chat.id)) continue;

    if (filter.pinned === 'pinned' && !chat.pinned) continue;
    if (filter.pinned === 'unpinned' && chat.pinned) continue;

    if (fromMs !== undefined && chat.updatedAt < fromMs) continue;
    if (toMs !== undefined && chat.updatedAt > toMs) continue;

    if (!matchesLength(chat.turnCount, filter.length, chat.indexStatus === 'indexed')) {
      continue;
    }

    if (filter.hasCode && !chat.hasCodeBlocks) continue;
    if (filter.hasAttachments && !chat.hasAttachments) continue;
    if (filter.usesGem && !chat.gem) continue;
    if (filter.gemId && chat.gem?.id !== filter.gemId) continue;

    const qRes = matchesQuery(chat, parsedQuery, filter.titleOnly, highlightRegex);
    if (!qRes.matched) continue;

    matched.push({
      chat,
      snippet: qRes.snippet,
      matchedInTitle: qRes.matchedInTitle,
      matchedInBody: qRes.matchedInBody,
    });
  }

  const dir = filter.sortDirection === 'asc' ? 1 : -1;

  matched.sort((a, b) => {
    let cmp = 0;
    switch (filter.sortField) {
      case 'updatedAt':
        cmp = a.chat.updatedAt - b.chat.updatedAt;
        if (cmp === 0) cmp = b.chat.listOrder - a.chat.listOrder;
        break;
      case 'title':
        cmp = a.chat.title.localeCompare(b.chat.title, undefined, { sensitivity: 'base' });
        break;
      case 'turnCount':
        cmp = a.chat.turnCount - b.chat.turnCount;
        break;
      case 'wordCount':
        cmp = a.chat.wordCount - b.chat.wordCount;
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return a.chat.listOrder - b.chat.listOrder;
  });

  return {
    items: matched,
    parsedQuery,
    highlightRegex,
  };
}

export function countActiveFilters(filter: FilterState): number {
  let count = 0;
  if (filter.datePreset !== 'all') count++;
  if (filter.pinned !== 'all') count++;
  if (filter.length !== 'all') count++;
  if (filter.hasCode) count++;
  if (filter.hasAttachments) count++;
  if (filter.usesGem || filter.gemId) count++;
  if (filter.selectedOnly) count++;
  return count;
}
