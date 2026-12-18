import {
  Code2,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  MessageSquare,
  Pin,
  PinOff,
  Sparkles,
} from 'lucide-react';
import type { MouseEvent } from 'react';
import type { FilteredChatItem } from '../../search/filterEngine';
import type { ChatRecord } from '../../types/chat';

interface ChatListProps {
  items: FilteredChatItem[];
  highlightRegex: RegExp | null;
  selectedIds: ReadonlySet<string>;
  activeChatId: string | null;
  focusedIndex: number;
  totalChats: number;
  onRowClick: (chat: ChatRecord, index: number) => void;
  onCheckboxClick: (
    chatId: string,
    index: number,
    shiftKey: boolean,
    event: MouseEvent,
  ) => void;
  onTogglePin: (chat: ChatRecord) => void;
  onCopyEmail: (chat: ChatRecord) => void;
  onResetFilters: () => void;
}

function formatRelativeDate(epochMs: number): string {
  const diffSec = Math.floor((Date.now() - epochMs) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 7) return `${days}d ago`;
  const d = new Date(epochMs);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function renderHighlightedText(text: string, regex: RegExp | null) {
  if (!regex || !text) return text;
  const localRe = new RegExp(regex.source, 'gi');
  const nodes: Array<string | { hit: string; key: number }> = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  while ((m = localRe.exec(text)) !== null) {
    if (m[0].length === 0) {
      localRe.lastIndex++;
      continue;
    }
    if (m.index > last) {
      nodes.push(text.slice(last, m.index));
    }
    nodes.push({ hit: m[0], key: k++ });
    last = m.index + m[0].length;
    if (k > 60) break;
  }

  if (last < text.length) {
    nodes.push(text.slice(last));
  }

  return nodes.map((part) =>
    typeof part === 'string' ? (
      part
    ) : (
      <mark key={part.key} className="search-hit">
        {part.hit}
      </mark>
    ),
  );
}

export function ChatList({
  items,
  highlightRegex,
  selectedIds,
  activeChatId,
  focusedIndex,
  totalChats,
  onRowClick,
  onCheckboxClick,
  onTogglePin,
  onCopyEmail,
  onResetFilters,
}: ChatListProps) {
  if (items.length === 0) {
    return (
      <div className="chat-list">
        <div className="empty-state">
          <MessageSquare size={32} aria-hidden="true" />
          <h2>{totalChats === 0 ? 'No chats cached yet' : 'No matching chats'}</h2>
          <p>
            {totalChats === 0
              ? 'Click Refresh to sync conversations from your active Gemini session in this browser profile.'
              : 'Adjust your search query or clear active filters to see more chats.'}
          </p>
          {totalChats > 0 && (
            <button type="button" className="btn" onClick={onResetFilters}>
              Clear filters & search
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="chat-list" role="list" aria-label="Gemini chats">
      {items.map(({ chat, snippet }, index) => {
        const isSelected = selectedIds.has(chat.id);
        const isActive = activeChatId === chat.id;
        const isFocused = focusedIndex === index;
        const exactDate = new Date(chat.updatedAt).toLocaleString();

        const rowClass = [
          'chat-row',
          isSelected ? 'selected' : '',
          isActive ? 'active' : '',
          isFocused ? 'kb-focused' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <div
            key={chat.id}
            role="listitem"
            className={rowClass}
            data-chat-id={chat.id}
            onClick={() => onRowClick(chat, index)}
          >
            <div
              className="row-checkbox-wrap"
              onClick={(e) => onCheckboxClick(chat.id, index, e.shiftKey, e)}
            >
              <input
                type="checkbox"
                className="row-checkbox"
                checked={isSelected}
                onChange={() => {}}
                aria-label={`Select ${chat.title}`}
              />
            </div>

            <div className="row-main">
              <div className="row-title-line">
                {chat.pinned && (
                  <Pin size={13} className="row-pin-icon" aria-label="Pinned" />
                )}
                <span className="row-title" title={chat.title}>
                  {renderHighlightedText(chat.title, highlightRegex)}
                </span>
              </div>

              <div className="row-meta">
                <span title={exactDate}>{formatRelativeDate(chat.updatedAt)}</span>

                {chat.indexStatus === 'indexed' ? (
                  <span>
                    {chat.turnCount} {chat.turnCount === 1 ? 'turn' : 'turns'}
                  </span>
                ) : chat.indexStatus === 'error' ? (
                  <span className="badge badge-error" title={chat.indexError}>
                    Index error
                  </span>
                ) : (
                  <span className="badge-pending">Pending index…</span>
                )}

                {chat.gem && (
                  <span className="badge badge-gem">
                    <Sparkles size={10} aria-hidden="true" />
                    {chat.gem.name ?? 'Gem'}
                  </span>
                )}

                {chat.hasCodeBlocks && (
                  <span className="badge" title="Contains code blocks">
                    <Code2 size={10} aria-hidden="true" />
                    Code
                  </span>
                )}

                {chat.hasAttachments && (
                  <span className="badge" title="Contains images or attachments">
                    <ImageIcon size={10} aria-hidden="true" />
                    Images
                  </span>
                )}
              </div>

              {snippet && (
                <div className="row-snippet">
                  {renderHighlightedText(snippet, highlightRegex)}
                </div>
              )}
            </div>

            <div
              className="row-quick-actions"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="row-action-btn"
                title="Copy formatted HTML for email (Gmail)"
                aria-label={`Copy ${chat.title} for email`}
                onClick={() => onCopyEmail(chat)}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="row-action-btn"
                title={chat.pinned ? 'Unpin chat' : 'Pin chat'}
                aria-label={chat.pinned ? `Unpin ${chat.title}` : `Pin ${chat.title}`}
                onClick={() => onTogglePin(chat)}
              >
                {chat.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              </button>
              <a
                href={chat.url}
                target="_blank"
                rel="noopener noreferrer"
                className="row-action-btn"
                title="Open in Gemini"
                aria-label={`Open ${chat.title} in Gemini`}
              >
                <ExternalLink size={14} />
              </a>
            </div>
          </div>
        );
      })}
    </div>
  );
}
