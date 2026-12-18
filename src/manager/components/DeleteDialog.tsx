import { AlertTriangle, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { exportChatsAsDownload } from '../../export/exporter';
import type { BatchProgress, ChatRecord } from '../../types/chat';

interface DeleteDialogProps {
  open: boolean;
  chats: ChatRecord[];
  listTruncated?: boolean;
  ensureHydrated: (chat: ChatRecord, signal?: AbortSignal) => Promise<ChatRecord>;
  onExecuteDelete: (
    targets: ChatRecord[],
    options: {
      signal: AbortSignal;
      onProgress: (p: BatchProgress) => void;
    },
  ) => Promise<BatchProgress>;
  onClose: () => void;
  onComplete: (result: BatchProgress) => void;
}

export function DeleteDialog({
  open,
  chats,
  listTruncated = false,
  ensureHydrated,
  onExecuteDelete,
  onClose,
  onComplete,
}: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const pinnedCount = useMemo(() => chats.filter((c) => c.pinned).length, [chats]);
  const [excludePinned, setExcludePinned] = useState(true);
  const [backupFirst, setBackupFirst] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  const [phase, setPhase] = useState<'confirm' | 'backing_up' | 'deleting' | 'summary'>('confirm');
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setExcludePinned(pinnedCount > 0 && pinnedCount < chats.length);
      setBackupFirst(false);
      setReviewOpen(false);
      setPhase('confirm');
      setProgress(null);
      setError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, pinnedCount, chats.length]);

  const effectiveTargets = useMemo(() => {
    return excludePinned ? chats.filter((c) => !c.pinned) : chats;
  }, [chats, excludePinned]);

  const handleCloseEvent = () => {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = '';
    abortRef.current?.abort();
    abortRef.current = null;
    onClose();
  };

  const handleConfirmDelete = async () => {
    if (effectiveTargets.length === 0) return;
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (backupFirst) {
        setPhase('backing_up');
        await exportChatsAsDownload(
          effectiveTargets,
          { format: 'json', includeThinking: true, downloadImages: false },
          { ensureHydrated, signal: controller.signal },
        );
      }

      if (controller.signal.aborted) {
        setPhase('confirm');
        return;
      }

      setPhase('deleting');
      const result = await onExecuteDelete(effectiveTargets, {
        signal: controller.signal,
        onProgress: setProgress,
      });

      setProgress(result);
      onComplete(result);

      if (result.failed.length === 0 && !result.cancelled) {
        dialogRef.current?.close('deleted');
      } else {
        setPhase('summary');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPhase('confirm');
        return;
      }
      setError(err instanceof Error ? err.message : 'Deletion failed');
      setPhase('summary');
    }
  };

  const isBusy = phase === 'backing_up' || phase === 'deleting';
  const pct =
    progress && progress.total > 0
      ? Math.round((progress.completed / progress.total) * 100)
      : 0;

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-labelledby="delete-dialog-title"
      {...({ closedby: isBusy ? 'none' : 'closerequest' } as Record<string, string>)}
      onClose={handleCloseEvent}
      onCancel={(e) => {
        if (isBusy) e.preventDefault();
      }}
    >
      <div className="dialog-header">
        <h1 id="delete-dialog-title">
          {phase === 'summary'
            ? 'Deletion summary'
            : `Delete ${effectiveTargets.length} ${effectiveTargets.length === 1 ? 'chat' : 'chats'}?`}
        </h1>
        <button
          type="button"
          className="btn btn-icon"
          disabled={isBusy}
          onClick={() => dialogRef.current?.close()}
          aria-label="Close delete dialog"
        >
          <X size={16} />
        </button>
      </div>

      <div className="dialog-body">
        {phase === 'confirm' && (
          <>
            <div className="alert-box danger">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <AlertTriangle size={16} />
                Permanent action — Gemini has no Trash
              </div>
              <span>
                Deleted chats are removed permanently from your Google Gemini account and local cache.
              </span>
            </div>

            {listTruncated && (
              <div className="alert-box warn">
                <strong>Chat list is incomplete.</strong>
                <span>
                  Gemini stopped loading older chats due to its pagination limit. Unloaded older
                  chats are not included here and will be fetched automatically after this deletion.
                </span>
              </div>
            )}

            {pinnedCount > 0 && (
              <div className="alert-box warn">
                <strong>
                  {pinnedCount} pinned {pinnedCount === 1 ? 'chat is' : 'chats are'} in this selection.
                </strong>
                <label className="option-row">
                  <input
                    type="checkbox"
                    checked={excludePinned}
                    onChange={(e) => setExcludePinned(e.target.checked)}
                  />
                  <span>Exclude pinned chats from deletion</span>
                </label>
              </div>
            )}

            <label className="option-row">
              <input
                type="checkbox"
                checked={backupFirst}
                onChange={(e) => setBackupFirst(e.target.checked)}
              />
              <span>
                <strong>Export JSON backup before deleting</strong>
                <span className="option-hint">
                  Downloads a backup archive of these chats before deleting them on Gemini.
                </span>
              </span>
            </label>

            {effectiveTargets.length > 0 && (
              <details
                open={reviewOpen}
                onToggle={(e) => setReviewOpen((e.target as HTMLDetailsElement).open)}
              >
                <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
                  Review {effectiveTargets.length}{' '}
                  {effectiveTargets.length === 1 ? 'chat' : 'chats'}
                </summary>
                {reviewOpen && (
                  <div className="review-list">
                    {effectiveTargets.slice(0, 500).map((c) => (
                      <div key={c.id} className="review-item">
                        <span className="review-item-title" title={c.title}>
                          {c.title}
                        </span>
                        <span className="review-item-date">
                          {new Date(c.updatedAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                    {effectiveTargets.length > 500 && (
                      <div className="review-item" style={{ color: 'var(--text-subtle)' }}>
                        …and {effectiveTargets.length - 500} more chats
                      </div>
                    )}
                  </div>
                )}
              </details>
            )}
          </>
        )}

        {phase === 'backing_up' && (
          <div>
            <p style={{ margin: '0 0 8px 0' }}>Creating JSON backup archive…</p>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: '40%' }} />
            </div>
          </div>
        )}

        {phase === 'deleting' && (
          <div>
            <p style={{ margin: '0 0 8px 0' }}>
              Deleting chats on Gemini ({progress?.completed ?? 0} /{' '}
              {progress?.total ?? effectiveTargets.length})…
            </p>
            <div className="progress-track">
              <div className="progress-fill danger" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        {phase === 'summary' && (
          <>
            {error && <div className="alert-box danger">{error}</div>}
            {progress && (
              <div className="alert-box warn">
                <strong>
                  Deleted {progress.succeeded} of {progress.total} chats
                  {progress.cancelled ? ' (cancelled)' : ''}.
                </strong>
                {progress.failed.length > 0 && (
                  <span>{progress.failed.length} failed to delete:</span>
                )}
              </div>
            )}
            {progress && progress.failed.length > 0 && (
              <div className="review-list">
                {progress.failed.map((f) => (
                  <div key={f.id} className="review-item">
                    <span className="review-item-title">{f.title}</span>
                    <span className="review-item-date" style={{ color: 'var(--danger)' }}>
                      {f.error}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="dialog-footer">
        {phase === 'confirm' && (
          <>
            <button
              type="button"
              className="btn"
              autoFocus
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={effectiveTargets.length === 0}
              onClick={() => void handleConfirmDelete()}
            >
              <Trash2 size={15} />
              Delete {effectiveTargets.length}{' '}
              {effectiveTargets.length === 1 ? 'chat' : 'chats'}
            </button>
          </>
        )}

        {isBusy && (
          <button
            type="button"
            className="btn"
            onClick={() => abortRef.current?.abort()}
          >
            Cancel
          </button>
        )}

        {phase === 'summary' && (
          <button
            type="button"
            className="btn btn-primary"
            autoFocus
            onClick={() => dialogRef.current?.close()}
          >
            Done
          </button>
        )}
      </div>
    </dialog>
  );
}
