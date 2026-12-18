import type { ChatRecord } from '../types/chat';
import { buildRichChatHtmlFragment } from './html';

function buildPlainTextTranscript(chat: ChatRecord, includeThinking: boolean): string {
  const lines: string[] = [
    chat.title,
    `URL: ${chat.url}`,
    `Updated: ${new Date(chat.updatedAt).toLocaleString()}`,
    '',
  ];

  for (const turn of chat.turns) {
    lines.push('YOU:');
    lines.push(turn.userText.trim());
    lines.push('');
    lines.push('GEMINI:');
    if (includeThinking && turn.thinkingText) {
      lines.push('[Thinking process]');
      lines.push(turn.thinkingText.trim());
      lines.push('');
    }
    lines.push(turn.modelText.trim());
    if (turn.citations.length > 0) {
      lines.push('');
      lines.push('Sources:');
      for (const c of turn.citations) {
        lines.push(`- ${c.title || c.domain || c.url}: ${c.url}`);
      }
    }
    lines.push('');
    lines.push('----------------------------------------');
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

/**
 * Copies a single chat as rich inline-styled HTML (text/html) with a text/plain fallback,
 * ready to paste directly into Gmail or other rich-text editors.
 */
export async function copyChatAsRichHtml(
  chat: ChatRecord,
  options?: { includeThinking?: boolean },
): Promise<void> {
  const includeThinking = options?.includeThinking ?? false;
  const html = await buildRichChatHtmlFragment(chat, {
    includeThinking,
    forEmailClipboard: true,
  });
  const plain = buildPlainTextTranscript(chat, includeThinking);

  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const item = new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([plain], { type: 'text/plain' }),
    });
    await navigator.clipboard.write([item]);
    return;
  }

  // Fallback for restricted clipboard environments
  await navigator.clipboard.writeText(plain);
}
