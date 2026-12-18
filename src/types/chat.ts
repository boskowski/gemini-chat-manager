export interface ChatAttachment {
  url: string;
  title?: string;
  mimeType?: string;
  kind: 'image' | 'file' | 'generated_image';
}

export interface ChatCitation {
  url: string;
  title?: string;
  domain?: string;
}

export interface ChatTurn {
  id: string;
  userText: string;
  modelText: string;
  thinkingText?: string;
  timestamp?: number; // epoch ms
  userAttachments: ChatAttachment[];
  modelImages: ChatAttachment[];
  citations: ChatCitation[];
}

export interface ChatGemInfo {
  id: string;
  name?: string;
}

export type IndexStatus = 'metadata_only' | 'indexed' | 'error';

export interface ChatRecord {
  id: string; // canonical hex id without c_ prefix, e.g. "a1b2c3d4e5f60708"
  rpcId: string; // prefixed id for Gemini RPC, e.g. "c_a1b2c3d4e5f60708"
  url: string; // https://gemini.google.com/app/<id>
  title: string;
  pinned: boolean;
  hidden?: boolean;
  gem?: ChatGemInfo;
  createdAt?: number; // epoch ms (earliest turn or conversation timestamp)
  updatedAt: number; // epoch ms (latest activity timestamp)
  listOrder: number; // 0 = most recent as returned by MaZiqc

  // Stage-2 indexed fields
  indexStatus: IndexStatus;
  indexedAt?: number;
  indexError?: string;
  turns: ChatTurn[];

  // Precomputed facets & stats for instant filtering/sorting
  turnCount: number;
  wordCount: number;
  charCount: number;
  hasCodeBlocks: boolean;
  hasAttachments: boolean;
  hasThinking: boolean;
  searchBodyLower: string; // concatenated user + model text in lowercase
}

export type DatePreset = 'all' | '7d' | '30d' | '90d' | '365d' | 'custom';
export type PinnedFilter = 'all' | 'pinned' | 'unpinned';
export type LengthFilter = 'all' | 'single' | 'short' | 'medium' | 'long';
export type SortField = 'updatedAt' | 'title' | 'turnCount' | 'wordCount';
export type SortDirection = 'desc' | 'asc';

export interface FilterState {
  query: string;
  titleOnly: boolean;
  regexMode: boolean;
  datePreset: DatePreset;
  dateFrom: string; // YYYY-MM-DD or ''
  dateTo: string; // YYYY-MM-DD or ''
  pinned: PinnedFilter;
  length: LengthFilter;
  hasCode: boolean;
  hasAttachments: boolean;
  usesGem: boolean;
  gemId: string; // '' for any gem
  selectedOnly: boolean;
  sortField: SortField;
  sortDirection: SortDirection;
}

export const DEFAULT_FILTER_STATE: FilterState = {
  query: '',
  titleOnly: false,
  regexMode: false,
  datePreset: 'all',
  dateFrom: '',
  dateTo: '',
  pinned: 'all',
  length: 'all',
  hasCode: false,
  hasAttachments: false,
  usesGem: false,
  gemId: '',
  selectedOnly: false,
  sortField: 'updatedAt',
  sortDirection: 'desc',
};

export type ExportFormat = 'markdown' | 'json' | 'html';

export interface ExportOptions {
  format: ExportFormat;
  includeThinking: boolean;
  downloadImages: boolean;
}

export type SyncPhase =
  | 'idle'
  | 'authenticating'
  | 'listing'
  | 'indexing'
  | 'paused'
  | 'signed_out'
  | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  totalChats: number;
  indexedChats: number;
  failedChats: number;
  lastListSyncAt?: number;
  listTruncated?: boolean;
  message?: string;
  warning?: string;
  error?: string;
}

export interface BatchProgress {
  total: number;
  completed: number;
  succeeded: number;
  failed: Array<{ id: string; title: string; error: string }>;
  cancelled: boolean;
}
