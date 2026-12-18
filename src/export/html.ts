import type { ChatRecord, ExportOptions } from '../types/chat';
import {
  escapeHtml,
  renderMarkdownToRawHtml,
  sanitizeHtmlString,
} from '../utils/sanitize';
import type { AssetResolutionMap } from './markdown';

/**
 * Applies inline CSS onto sanitized Markdown HTML elements so that pasting into Gmail
 * (or email clients that strip <style> blocks) keeps clean, readable typography,
 * code blocks, tables, blockquotes, and links.
 */
function applyInlineEmailStyles(html: string): string {
  return html
    .replace(/<p>/g, '<p style="margin:0 0 10px 0;line-height:1.55;">')
    .replace(
      /<h1>/g,
      '<h1 style="margin:14px 0 8px 0;font-size:18px;font-weight:700;line-height:1.3;">',
    )
    .replace(
      /<h2>/g,
      '<h2 style="margin:14px 0 8px 0;font-size:16px;font-weight:700;line-height:1.35;">',
    )
    .replace(
      /<h3>/g,
      '<h3 style="margin:12px 0 6px 0;font-size:14.5px;font-weight:600;line-height:1.35;">',
    )
    .replace(/<ul>/g, '<ul style="margin:0 0 10px 0;padding-left:22px;line-height:1.55;">')
    .replace(/<ol>/g, '<ol style="margin:0 0 10px 0;padding-left:22px;line-height:1.55;">')
    .replace(/<li>/g, '<li style="margin:3px 0;">')
    .replace(
      /<blockquote>/g,
      '<blockquote style="margin:10px 0;padding:8px 12px;border-left:3px solid #cbd5e1;background:#f8fafc;color:#334155;">',
    )
    .replace(
      /<pre>/g,
      '<pre style="margin:10px 0;padding:12px;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:6px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.45;color:#0f172a;">',
    )
    .replace(
      /<code>/g,
      '<code style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:0.9em;background:#f1f5f9;padding:1px 4px;border-radius:3px;">',
    )
    .replace(
      /<code class="([^"]+)">/g,
      '<code class="$1" style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;background:transparent;padding:0;">',
    )
    .replace(
      /<table>/g,
      '<table style="border-collapse:collapse;width:100%;margin:10px 0;font-size:13px;">',
    )
    .replace(
      /<th>/g,
      '<th style="border:1px solid #cbd5e1;padding:6px 10px;background:#f1f5f9;text-align:left;font-weight:600;">',
    )
    .replace(
      /<td>/g,
      '<td style="border:1px solid #cbd5e1;padding:6px 10px;vertical-align:top;">',
    )
    .replace(/<a /g, '<a style="color:#1d4ed8;text-decoration:underline;" ')
    .replace(/<hr\s*\/?>/g, '<hr style="border:none;border-top:1px solid #e2e8f0;margin:14px 0;">');
}

/**
 * Builds Gmail-compatible inline-styled HTML fragment (also used inside standalone HTML export).
 */
export async function buildRichChatHtmlFragment(
  chat: ChatRecord,
  options: { includeThinking: boolean; forEmailClipboard?: boolean },
  assets?: AssetResolutionMap,
): Promise<string> {
  const parts: string[] = [];
  const updatedStr = new Date(chat.updatedAt).toLocaleString();
  const gemLabel = chat.gem ? ` · Gem: ${escapeHtml(chat.gem.name ?? chat.gem.id)}` : '';

  parts.push(
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;font-size:14px;line-height:1.55;max-width:820px;">`,
  );

  // Header card
  parts.push(
    `<div style="border-bottom:2px solid #e2e8f0;padding-bottom:12px;margin-bottom:18px;">` +
      `<h1 style="margin:0 0 6px 0;font-size:20px;font-weight:700;color:#0f172a;">${escapeHtml(chat.title)}</h1>` +
      `<div style="font-size:12px;color:#475569;">` +
      `Updated ${escapeHtml(updatedStr)} · ${chat.turns.length} ${chat.turns.length === 1 ? 'turn' : 'turns'}${gemLabel} · ` +
      `<a href="${escapeHtml(chat.url)}" style="color:#1d4ed8;text-decoration:underline;">Open in Gemini</a>` +
      `</div></div>`,
  );

  if (chat.turns.length === 0) {
    parts.push(`<p style="color:#64748b;font-style:italic;">No messages captured for this chat.</p>`);
  }

  for (const turn of chat.turns) {
    const tsBadge = turn.timestamp
      ? `<span style="font-weight:400;font-size:11px;color:#64748b;margin-left:8px;">${escapeHtml(new Date(turn.timestamp).toLocaleString())}</span>`
      : '';

    // User turn
    const userHtml = applyInlineEmailStyles(
      await sanitizeHtmlString(renderMarkdownToRawHtml(turn.userText)),
    );
    parts.push(
      `<div style="margin-bottom:14px;padding:12px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:8px;">` +
        `<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#1d4ed8;margin-bottom:6px;">You${tsBadge}</div>` +
        `<div>${userHtml}</div>`,
    );

    if (turn.userAttachments.length > 0) {
      parts.push(`<div style="margin-top:8px;">`);
      for (const att of turn.userAttachments) {
        const src = assets?.byUrl.get(att.url) ?? att.url;
        const alt = escapeHtml(att.title || 'Attachment');
        parts.push(
          `<div style="margin:6px 0;"><img src="${escapeHtml(src)}" alt="${alt}" referrerpolicy="no-referrer" style="max-width:100%;height:auto;border-radius:6px;border:1px solid #e2e8f0;" /></div>`,
        );
      }
      parts.push(`</div>`);
    }
    parts.push(`</div>`);

    // Model turn
    parts.push(
      `<div style="margin-bottom:22px;padding:12px 16px;background:#ffffff;border:1px solid #e2e8f0;border-left:4px solid #6366f1;border-radius:8px;">` +
        `<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#4f46e5;margin-bottom:8px;">Gemini</div>`,
    );

    if (options.includeThinking && turn.thinkingText) {
      const thinkHtml = applyInlineEmailStyles(
        await sanitizeHtmlString(renderMarkdownToRawHtml(turn.thinkingText)),
      );
      if (options.forEmailClipboard) {
        parts.push(
          `<div style="margin:0 0 12px 0;padding:10px 12px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:6px;font-size:12.5px;color:#475569;">` +
            `<div style="font-weight:600;margin-bottom:4px;color:#334155;">Thinking process</div>` +
            `${thinkHtml}</div>`,
        );
      } else {
        parts.push(
          `<details style="margin:0 0 12px 0;padding:8px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:13px;color:#475569;">` +
            `<summary style="cursor:pointer;font-weight:600;color:#334155;">Thinking process</summary>` +
            `<div style="margin-top:8px;">${thinkHtml}</div></details>`,
        );
      }
    }

    const modelHtml = applyInlineEmailStyles(
      await sanitizeHtmlString(renderMarkdownToRawHtml(turn.modelText)),
    );
    parts.push(`<div>${modelHtml}</div>`);

    if (turn.modelImages.length > 0) {
      parts.push(`<div style="margin-top:10px;">`);
      for (const img of turn.modelImages) {
        const src = assets?.byUrl.get(img.url) ?? img.url;
        const alt = escapeHtml(img.title || 'Generated image');
        parts.push(
          `<div style="margin:6px 0;"><img src="${escapeHtml(src)}" alt="${alt}" referrerpolicy="no-referrer" style="max-width:100%;height:auto;border-radius:6px;border:1px solid #e2e8f0;" /></div>`,
        );
      }
      parts.push(`</div>`);
    }

    if (turn.citations.length > 0) {
      parts.push(
        `<div style="margin-top:12px;padding-top:8px;border-top:1px solid #f1f5f9;font-size:12px;color:#475569;">` +
          `<div style="font-weight:600;margin-bottom:4px;">Sources</div><ul style="margin:0;padding-left:18px;">`,
      );
      for (const cite of turn.citations) {
        const label = escapeHtml(cite.title || cite.domain || cite.url);
        parts.push(
          `<li style="margin:2px 0;"><a href="${escapeHtml(cite.url)}" style="color:#1d4ed8;text-decoration:underline;">${label}</a></li>`,
        );
      }
      parts.push(`</ul></div>`);
    }

    parts.push(`</div>`);
  }

  parts.push(`</div>`);
  return parts.join('\n');
}

/**
 * Formats a complete standalone archival HTML file suitable for offline viewing or printing to PDF.
 */
export async function formatChatToStandaloneHtml(
  chat: ChatRecord,
  options: ExportOptions,
  assets?: AssetResolutionMap,
): Promise<string> {
  const fragment = await buildRichChatHtmlFragment(
    chat,
    { includeThinking: options.includeThinking, forEmailClipboard: false },
    assets,
  );

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="referrer" content="no-referrer" />
  <title>${escapeHtml(chat.title)} — Gemini Chat Export</title>
  <style>
    body {
      margin: 0;
      padding: 32px 20px;
      background: #f8fafc;
      color: #0f172a;
      display: flex;
      justify-content: center;
    }
    main {
      width: 100%;
      max-width: 840px;
      background: #ffffff;
      padding: 32px;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05);
    }
    pre {
      white-space: pre-wrap;
      word-break: break-word;
    }
    @media print {
      body {
        background: #ffffff;
        padding: 0;
      }
      main {
        border: none;
        box-shadow: none;
        padding: 0;
        max-width: none;
      }
    }
  </style>
</head>
<body>
  <main>
${fragment}
  </main>
</body>
</html>
`;
}
