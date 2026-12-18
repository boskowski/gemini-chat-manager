import { Database, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { SyncStatus } from '../../types/chat';
import {
  getResolvedSystemTheme,
  type ThemePreference,
} from '../../utils/theme';

interface SettingsDialogProps {
  open: boolean;
  theme: ThemePreference;
  syncStatus: SyncStatus;
  onChangeTheme: (pref: ThemePreference) => void;
  onFullSync: () => void;
  onRebuildIndex: () => void;
  onClearCache: () => void;
  onClose: () => void;
}

export function SettingsDialog({
  open,
  theme,
  syncStatus,
  onChangeTheme,
  onFullSync,
  onRebuildIndex,
  onClearCache,
  onClose,
}: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const systemResolved = getResolvedSystemTheme();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleCloseEvent = () => {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = '';
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-labelledby="settings-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={handleCloseEvent}
    >
      <div className="dialog-header">
        <h1 id="settings-dialog-title">Settings & Shortcuts</h1>
        <button
          type="button"
          className="btn btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close settings"
        >
          <X size={16} />
        </button>
      </div>

      <div className="dialog-body">
        <div>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Appearance</div>
          <div className="theme-segment" role="radiogroup" aria-label="Color theme">
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'system'}
              className={`theme-btn ${theme === 'system' ? 'active' : ''}`}
              onClick={() => onChangeTheme('system')}
            >
              System ({systemResolved})
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              className={`theme-btn ${theme === 'light' ? 'active' : ''}`}
              onClick={() => onChangeTheme('light')}
            >
              Light
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              className={`theme-btn ${theme === 'dark' ? 'active' : ''}`}
              onClick={() => onChangeTheme('dark')}
            >
              Dark
            </button>
          </div>
        </div>

        <div>
          <div style={{ fontWeight: 600, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Database size={14} /> Local Cache (IndexedDB)
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10 }}>
            {syncStatus.totalChats} cached chats · {syncStatus.indexedChats} fully indexed
            {syncStatus.failedChats > 0 ? ` · ${syncStatus.failedChats} errors` : ''}
            {syncStatus.lastListSyncAt
              ? ` · Last synced ${new Date(syncStatus.lastListSyncAt).toLocaleString()}`
              : ''}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onFullSync();
                dialogRef.current?.close();
              }}
            >
              <RefreshCw size={14} />
              Full list sync
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onRebuildIndex();
                dialogRef.current?.close();
              }}
            >
              <RefreshCw size={14} />
              Re-index all bodies
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger-ghost"
              onClick={() => {
                onClearCache();
                dialogRef.current?.close();
              }}
            >
              <Trash2 size={14} />
              Clear local cache
            </button>
          </div>
        </div>

        <div>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Keyboard Shortcuts</div>
          <div className="shortcuts-grid">
            <kbd>/</kbd>
            <span>Focus search box</span>
            <kbd>j / k or ↑ / ↓</kbd>
            <span>Move focus through chat list</span>
            <kbd>x</kbd>
            <span>Toggle selection on focused chat</span>
            <kbd>Shift + Click</kbd>
            <span>Select a range of chats</span>
            <kbd>Enter</kbd>
            <span>Open or close split preview</span>
            <kbd>Esc</kbd>
            <span>Close preview pane</span>
          </div>
        </div>
      </div>

      <div className="dialog-footer" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Unofficial extension — not affiliated with Google.
        </span>
        <button
          type="button"
          className="btn btn-primary"
          autoFocus
          onClick={() => dialogRef.current?.close()}
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
