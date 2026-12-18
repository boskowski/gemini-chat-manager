import type { ChatRecord, ExportOptions } from '../types/chat';

export interface AssetResolutionMap {
  // Original image URL -> local path (e.g. "assets/abc-1.png") or data URI
  byUrl: Map<string, string>;
}

function yamlEscape(value: string): string {
  return JSON.stringify(value);
}

export function formatChatToMarkdown(
  chat: ChatRecord,
  options: ExportOptions,
  assets?: AssetResolutionMap,
): string {
  const lines: string[] = [];

  lines.push('---');
  lines.push(`title: ${yamlEscape(chat.title)}`);
  lines.push(`id: ${yamlEscape(chat.id)}`);
  lines.push(`url: ${yamlEscape(chat.url)}`);
  lines.push(`updated_at: ${yamlEscape(new Date(chat.updatedAt).toISOString())}`);
  if (chat.createdAt) {
    lines.push(`created_at: ${yamlEscape(new Date(chat.createdAt).toISOString())}`);
  }
  lines.push(`pinned: ${chat.pinned ? 'true' : 'false'}`);
  if (chat.gem) {
    lines.push(`gem: ${yamlEscape(chat.gem.name ?? chat.gem.id)}`);
  }
  lines.push(`turns: ${chat.turns.length}`);
  lines.push(`exported_at: ${yamlEscape(new Date().toISOString())}`);
  lines.push('---');
  lines.push('');
  lines.push(`# ${chat.title}`);
  lines.push('');

  if (chat.turns.length === 0) {
    lines.push('_No messages captured for this chat._');
    return lines.join('\n');
  }

  chat.turns.forEach((turn, idx) => {
    const tsLabel = turn.timestamp
      ? ` — ${new Date(turn.timestamp).toLocaleString()}`
      : '';

    lines.push(`## You${tsLabel}`);
    lines.push('');
    if (turn.userText) {
      lines.push(turn.userText.trim());
      lines.push('');
    }
    if (turn.userAttachments.length > 0) {
      for (const att of turn.userAttachments) {
        const target = assets?.byUrl.get(att.url) ?? att.url;
        const label = att.title || 'Attachment';
        lines.push(`![${label}](${target})`);
      }
      lines.push('');
    }

    lines.push('## Gemini');
    lines.push('');

    if (options.includeThinking && turn.thinkingText) {
      lines.push('<details>');
      lines.push('<summary>Thinking process</summary>');
      lines.push('');
      lines.push(turn.thinkingText.trim());
      lines.push('');
      lines.push('</details>');
      lines.push('');
    }

    if (turn.modelText) {
      lines.push(turn.modelText.trim());
      lines.push('');
    }

    if (turn.modelImages.length > 0) {
      for (const img of turn.modelImages) {
        const target = assets?.byUrl.get(img.url) ?? img.url;
        const label = img.title || 'Generated image';
        lines.push(`![${label}](${target})`);
      }
      lines.push('');
    }

    if (turn.citations.length > 0) {
      lines.push('**Sources:**');
      for (const cite of turn.citations) {
        const label = cite.title || cite.domain || cite.url;
        lines.push(`- [${label}](${cite.url})`);
      }
      lines.push('');
    }

    if (idx < chat.turns.length - 1) {
      lines.push('---');
      lines.push('');
    }
  });

  return lines.join('\n').trimEnd() + '\n';
}
