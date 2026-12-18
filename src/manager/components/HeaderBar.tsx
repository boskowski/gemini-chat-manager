import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { RefObject } from 'react';
import type { FilterState, SyncStatus } from '../../types/chat';

interface HeaderBarProps {
  filter: FilterState;
  regexError?: string;
  syncStatus: SyncStatus;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onChangeFilter: (patch: Partial<FilterState>) => void;
  onRefresh: (fullSync?: boolean) => void;
  onPauseSync: () => void;
  onResumeSync: () => void;
  onOpenSettings: () => void;
}

export function HeaderBar({
  filter,
  regexError,
  syncStatus,
  searchInputRef,
  onChangeFilter,
  onRefresh,
  onPauseSync,
  onResumeSync,
  onOpenSettings,
}: HeaderBarProps) {
  const isBusy =
    syncStatus.phase === 'authenticating' ||
    syncStatus.phase === 'listing' ||
    syncStatus.phase === 'indexing';

  const syncLabel = (() => {
    switch (syncStatus.phase) {
      case 'authenticating':
        return 'Connecting…';
      case 'listing':
        return syncStatus.message ?? 'Fetching list…';
      case 'indexing':
        return `Indexing ${syncStatus.indexedChats}/${syncStatus.totalChats}`;
      case 'paused':
        return `Paused (${syncStatus.indexedChats}/${syncStatus.totalChats})`;
      case 'signed_out':
        return 'Signed out';
      case 'error':
        return 'Sync error';
      default:
        return syncStatus.totalChats > 0
          ? `${syncStatus.indexedChats}/${syncStatus.totalChats} indexed`
          : 'Ready';
    }
  })();

  const pillClass =
    syncStatus.phase === 'signed_out'
      ? 'sync-pill signed-out'
      : syncStatus.phase === 'error'
        ? 'sync-pill error'
        : syncStatus.phase === 'paused'
          ? 'sync-pill paused'
          : 'sync-pill';

  return (
    <header className="header-bar">
      <div className="brand">
        <img src="./icons/icon-48.png" alt="" className="brand-icon" />
        <span>Chat Manager</span>
      </div>

      <div className={`search-wrap ${regexError ? 'has-error' : ''}`}>
        <Search size={16} className="search-icon" aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="search"
          className="search-input"
          value={filter.query}
          onChange={(e) => onChangeFilter({ query: e.target.value })}
          placeholder='Search chats… ("exact phrase", -exclude, / to focus)'
          aria-label="Search chats"
        />
        {filter.query && (
          <button
            type="button"
            className="icon-toggle"
            onClick={() => onChangeFilter({ query: '' })}
            aria-label="Clear search"
            title="Clear search"
          >
            <X size={14} />
          </button>
        )}
        <div className="search-toggles">
          <button
            type="button"
            className={`icon-toggle ${filter.titleOnly ? 'active' : ''}`}
            aria-pressed={filter.titleOnly}
            onClick={() => onChangeFilter({ titleOnly: !filter.titleOnly })}
            title="Search chat titles only"
          >
            Title
          </button>
          <button
            type="button"
            className={`icon-toggle ${filter.regexMode ? 'active' : ''}`}
            aria-pressed={filter.regexMode}
            onClick={() => onChangeFilter({ regexMode: !filter.regexMode })}
            title="Toggle regular expression search"
          >
            .*
          </button>
        </div>
      </div>

      <div className="header-actions">
        <div className={pillClass} title={syncStatus.message ?? syncLabel}>
          {isBusy && <Loader2 size={14} className="spin" aria-hidden="true" />}
          {!isBusy && (syncStatus.phase === 'error' || syncStatus.phase === 'signed_out') && (
            <AlertTriangle size={14} aria-hidden="true" />
          )}
          {!isBusy && syncStatus.phase === 'idle' && syncStatus.totalChats > 0 && (
            <CheckCircle2 size={14} aria-hidden="true" />
          )}
          <span>{syncLabel}</span>
        </div>

        {syncStatus.phase === 'indexing' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={onPauseSync}
            title="Pause background body indexing"
          >
            <Pause size={14} />
            Pause
          </button>
        )}

        {syncStatus.phase === 'paused' && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onResumeSync}
            title="Resume background body indexing"
          >
            <Play size={14} />
            Resume
          </button>
        )}

        <button
          type="button"
          className="btn btn-sm"
          onClick={(e) => onRefresh(e.shiftKey)}
          disabled={syncStatus.phase === 'authenticating' || syncStatus.phase === 'listing'}
          title="Quick refresh recent chats (Shift+Click for full list sync)"
        >
          <RefreshCw size={14} className={syncStatus.phase === 'listing' ? 'spin' : ''} />
          Refresh
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenSettings}
          aria-label="Settings and shortcuts"
          title="Settings, cache & shortcuts"
        >
          <Settings size={16} />
        </button>
      </div>
    </header>
  );
}
