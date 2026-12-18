import { Download, FolderOutput, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  exportChatsAsDownload,
  exportChatsToFolder,
  supportsFolderExport,
  type ExportOutcome,
  type ExportProgress,
} from '../../export/exporter';
import type { ChatRecord, ExportFormat, ExportOptions } from '../../types/chat';

interface ExportDialogProps {
  open: boolean;
  chats: ChatRecord[];
  ensureHydrated: (chat: ChatRecord, signal?: AbortSignal) => Promise<ChatRecord>;
  onClose: () => void;
  onSuccess: (outcome: ExportOutcome) => void;
}

export function ExportDialog({
  open,
  chats,
  ensureHydrated,
  onClose,
  onSuccess,
}: ExportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [format, setFormat] = useState<ExportFormat>('markdown');
  const [includeThinking, setIncludeThinking] = useState(true);
  const [downloadImages, setDownloadImages] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canSaveToFolder = supportsFolderExport();
  const isSingle = chats.length === 1;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setError(null);
      setProgress(null);
      setRunning(false);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleCloseEvent = () => {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = '';
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    onClose();
  };

  const runExport = async (mode: 'download' | 'folder') => {
    setError(null);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const options: ExportOptions = {
      format,
      includeThinking,
      downloadImages,
    };

    try {
      const outcome =
        mode === 'folder'
          ? await exportChatsToFolder(chats, options, {
              ensureHydrated,
              onProgress: setProgress,
              signal: controller.signal,
            })
          : await exportChatsAsDownload(chats, options, {
              ensureHydrated,
              onProgress: setProgress,
              signal: controller.signal,
            });

      setRunning(false);
      onSuccess(outcome);
      dialogRef.current?.close('exported');
    } catch (err) {
      setRunning(false);
      if (err instanceof DOMException && err.name === 'AbortError') {
        // User cancelled directory picker or aborted export
        return;
      }
      setError(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const pct =
    progress && progress.total > 0
      ? Math.round((progress.completed / progress.total) * 100)
      : 0;

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-labelledby="export-dialog-title"
      {...({ closedby: running ? 'none' : 'any' } as Record<string, string>)}
      onClose={handleCloseEvent}
      onCancel={(e) => {
        if (running) e.preventDefault();
      }}
    >
      <div className="dialog-header">
        <h1 id="export-dialog-title">
          Export {chats.length} {chats.length === 1 ? 'chat' : 'chats'}
        </h1>
        <button
          type="button"
          className="btn btn-icon"
          disabled={running}
          onClick={() => dialogRef.current?.close()}
          aria-label="Close export dialog"
        >
          <X size={16} />
        </button>
      </div>

      <div className="dialog-body">
        <div>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Format</div>
          <div className="format-grid" role="radiogroup" aria-label="Export format">
            {(
              [
                {
                  id: 'markdown',
                  label: 'Markdown (.md)',
                  desc: 'YAML frontmatter + code fences',
                },
                {
                  id: 'json',
                  label: 'JSON (.json)',
                  desc: 'Structured turns & metadata',
                },
                {
                  id: 'html',
                  label: 'HTML (.html)',
                  desc: 'Offline reading & PDF print',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={format === opt.id}
                className={`format-card ${format === opt.id ? 'selected' : ''}`}
                disabled={running}
                onClick={() => setFormat(opt.id)}
              >
                <strong>{opt.label}</strong>
                <span>{opt.desc}</span>
              </button>
            ))}
          </div>
        </div>

        <label className="option-row">
          <input
            type="checkbox"
            checked={includeThinking}
            disabled={running}
            onChange={(e) => setIncludeThinking(e.target.checked)}
          />
          <span>
            <strong>Include thinking / reasoning blocks</strong>
            <span className="option-hint">
              Export model thought traces when present in a turn.
            </span>
          </span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            checked={downloadImages}
            disabled={running}
            onChange={(e) => setDownloadImages(e.target.checked)}
          />
          <span>
            <strong>Download and include images</strong>
            <span className="option-hint">
              {format === 'html'
                ? 'Embeds accessible images directly inside the HTML file.'
                : 'Saves accessible images into an assets/ subfolder and rewrites links.'}
            </span>
          </span>
        </label>

        {running && progress && (
          <div>
            <div style={{ fontSize: 12.5, marginBottom: 6, color: 'var(--text-muted)' }}>
              {progress.detail ?? 'Exporting…'}
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        {error && <div className="alert-box danger">{error}</div>}
      </div>

      <div className="dialog-footer">
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (running) {
              abortRef.current?.abort();
            } else {
              dialogRef.current?.close();
            }
          }}
        >
          Cancel
        </button>

        {canSaveToFolder && (
          <button
            type="button"
            className="btn"
            disabled={running || chats.length === 0}
            onClick={() => void runExport('folder')}
          >
            <FolderOutput size={15} />
            Save to folder…
          </button>
        )}

        <button
          type="button"
          className="btn btn-primary"
          autoFocus
          disabled={running || chats.length === 0}
          onClick={() => void runExport('download')}
        >
          <Download size={15} />
          {isSingle && !downloadImages ? 'Download file' : 'Download ZIP'}
        </button>
      </div>
    </dialog>
  );
}
