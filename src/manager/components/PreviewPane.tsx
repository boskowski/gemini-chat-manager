import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Pin,
  PinOff,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatRecord } from '../../types/chat';
import { isAllowedGoogleImageUrl } from '../../utils/imageHosts';
import {
  applyDomHighlights,
  renderMarkdownToRawHtml,
  safeSetHtml,
} from '../../utils/sanitize';

interface MarkdownBlockProps {
  markdown: string;
  highlightRegex: RegExp | null;
  onRendered?: () => void;
}

function MarkdownBlock({ markdown, highlightRegex, onRendered }: MarkdownBlockProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const el = ref.current;
    if (!el) return;

    const raw = renderMarkdownToRawHtml(markdown);
    void safeSetHtml(el, raw).then(() => {
      if (cancelled || !ref.current) return;
      applyDomHighlights(ref.current, highlightRegex);
      onRendered?.();
    });

    return () => {
      cancelled = true;
    };
  }, [markdown, highlightRegex, onRendered]);

  return <div ref={ref} className="md-content" />;
}

interface PreviewPaneProps {
  chat: ChatRecord;
  highlightRegex: RegExp | null;
  loadingBody: boolean;
  onClose: () => void;
  onTogglePin: (chat: ChatRecord) => void;
  onCopyEmail: (chat: ChatRecord) => Promise<boolean>;
  onExportSingle: (chat: ChatRecord) => void;
  onDeleteSingle: (chat: ChatRecord) => void;
  onRetryHydrate: (chat: ChatRecord) => void;
}

export function PreviewPane({
  chat,
  highlightRegex,
  loadingBody,
  onClose,
  onTogglePin,
  onCopyEmail,
  onExportSingle,
  onDeleteSingle,
  onRetryHydrate,
}: PreviewPaneProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [matchCount, setMatchCount] = useState(0);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [copiedFlash, setCopiedFlash] = useState(false);

  const recountMatches = () => {
    const container = bodyRef.current;
    if (!container) return;
    const hits = Array.from(container.querySelectorAll<HTMLElement>('mark.search-hit'));
    setMatchCount(hits.length);
    setActiveMatchIdx((prev) => {
      if (hits.length === 0) return 0;
      return prev >= hits.length ? 0 : prev;
    });
  };

  useEffect(() => {
    setActiveMatchIdx(0);
    // Defer a frame to catch marks inserted by async safeSetHtml
    const timer = window.setTimeout(recountMatches, 60);
    return () => window.clearTimeout(timer);
  }, [chat.id, chat.turns, highlightRegex]);

  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    const hits = Array.from(container.querySelectorAll<HTMLElement>('mark.search-hit'));
    hits.forEach((h, i) => {
      h.classList.toggle('active', i === activeMatchIdx);
    });
    const current = hits[activeMatchIdx];
    if (current && typeof current.scrollIntoView === 'function') {
      current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeMatchIdx, matchCount]);

  const jumpMatch = (delta: number) => {
    if (matchCount === 0) return;
    setActiveMatchIdx((prev) => (prev + delta + matchCount) % matchCount);
  };

  const handleCopy = async () => {
    const ok = await onCopyEmail(chat);
    if (ok) {
      setCopiedFlash(true);
      window.setTimeout(() => setCopiedFlash(false), 1800);
    }
  };

  return (
    <aside className="preview-pane" aria-label="Chat preview">
      <div className="preview-header">
        <div className="preview-header-top">
          <h2 className="preview-title">{chat.title}</h2>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Close preview"
            title="Close preview (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="preview-meta-row">
          <span>Updated {new Date(chat.updatedAt).toLocaleString()}</span>
          <span>
            {chat.turnCount} {chat.turnCount === 1 ? 'turn' : 'turns'}
          </span>
          {chat.wordCount > 0 && <span>{chat.wordCount.toLocaleString()} words</span>}
          {chat.pinned && (
            <span className="badge">
              <Pin size={10} /> Pinned
            </span>
          )}
          {chat.gem && (
            <span className="badge badge-gem">
              <Sparkles size={10} /> {chat.gem.name ?? 'Gem'}
            </span>
          )}
        </div>

        <div className="preview-toolbar">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void handleCopy()}
            disabled={loadingBody}
            title="Copy formatted HTML ready to paste into Gmail"
          >
            {copiedFlash ? <Check size={14} /> : <Copy size={14} />}
            {copiedFlash ? 'Copied for email' : 'Copy for email'}
          </button>

          <a
            href={chat.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
            style={{ textDecoration: 'none' }}
          >
            <ExternalLink size={14} />
            Open in Gemini
          </a>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onTogglePin(chat)}
          >
            {chat.pinned ? <PinOff size={14} /> : <Pin size={14} />}
            {chat.pinned ? 'Unpin' : 'Pin'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onExportSingle(chat)}
          >
            <Download size={14} />
            Export
          </button>

          <button
            type="button"
            className="btn btn-sm btn-danger-ghost"
            onClick={() => onDeleteSingle(chat)}
          >
            <Trash2 size={14} />
            Delete
          </button>
        </div>
      </div>

      {highlightRegex && matchCount > 0 && (
        <div className="match-nav">
          <span>
            Match <strong>{activeMatchIdx + 1}</strong> of <strong>{matchCount}</strong>
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => jumpMatch(-1)}
            aria-label="Previous match"
          >
            <ChevronUp size={14} />
            Prev
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => jumpMatch(1)}
            aria-label="Next match"
          >
            <ChevronDown size={14} />
            Next
          </button>
        </div>
      )}

      <div ref={bodyRef} className="preview-body">
        {loadingBody ? (
          <div className="empty-state">
            <Loader2 size={24} className="spin" />
            <p>Loading conversation turns from Gemini…</p>
          </div>
        ) : chat.indexStatus === 'error' && chat.turns.length === 0 ? (
          <div className="empty-state">
            <h2>Could not load chat body</h2>
            <p>{chat.indexError ?? 'An error occurred while loading turns.'}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onRetryHydrate(chat)}
            >
              Retry loading chat
            </button>
          </div>
        ) : chat.turns.length === 0 ? (
          <div className="empty-state">
            <p>No message turns found in this conversation.</p>
          </div>
        ) : (
          chat.turns.map((turn, idx) => (
            <div key={turn.id || idx} className="turn-group">
              <div className="turn-card user">
                <div className="turn-role">
                  <span>You</span>
                  {turn.timestamp && (
                    <span className="turn-ts">
                      {new Date(turn.timestamp).toLocaleString()}
                    </span>
                  )}
                </div>
                {turn.userText && (
                  <MarkdownBlock
                    markdown={turn.userText}
                    highlightRegex={highlightRegex}
                    onRendered={recountMatches}
                  />
                )}
                {turn.userAttachments.length > 0 && (
                  <div className="attachments-grid">
                    {turn.userAttachments.map((att, aIdx) => (
                      <a
                        key={aIdx}
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="attachment-thumb"
                      >
                        {isAllowedGoogleImageUrl(att.url) && (
                          <img
                            src={att.url}
                            alt={att.title ?? 'Attachment'}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <span>{att.title ?? 'Attachment'}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div className="turn-card model">
                <div className="turn-role">
                  <span>Gemini</span>
                </div>

                {turn.thinkingText && (
                  <details className="thinking-box">
                    <summary>Thinking process</summary>
                    <div className="thinking-content">
                      <MarkdownBlock
                        markdown={turn.thinkingText}
                        highlightRegex={highlightRegex}
                        onRendered={recountMatches}
                      />
                    </div>
                  </details>
                )}

                {turn.modelText && (
                  <MarkdownBlock
                    markdown={turn.modelText}
                    highlightRegex={highlightRegex}
                    onRendered={recountMatches}
                  />
                )}

                {turn.modelImages.length > 0 && (
                  <div className="attachments-grid">
                    {turn.modelImages.map((img, iIdx) => (
                      <a
                        key={iIdx}
                        href={img.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="attachment-thumb"
                      >
                        {isAllowedGoogleImageUrl(img.url) && (
                          <img
                            src={img.url}
                            alt={img.title ?? 'Generated image'}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <span>{img.title ?? 'Image'}</span>
                      </a>
                    ))}
                  </div>
                )}

                {turn.citations.length > 0 && (
                  <div className="citations-box">
                    <div className="citations-title">Sources</div>
                    <ul className="citations-list">
                      {turn.citations.map((cite, cIdx) => (
                        <li key={cIdx}>
                          <a href={cite.url} target="_blank" rel="noopener noreferrer">
                            {cite.title || cite.domain || cite.url}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
