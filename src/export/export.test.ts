import { describe, expect, it } from 'vitest';
import { createDemoChats } from '../utils/demoData';
import { createUniqueFilenameGenerator, slugifyTitle } from './filename';
import { buildRichChatHtmlFragment, formatChatToStandaloneHtml } from './html';
import { formatChatToJson } from './json';
import { formatChatToMarkdown } from './markdown';

describe('export formatters', () => {
  const chats = createDemoChats();
  const sample = chats[0];

  it('generates clean deduplicated filenames', () => {
    expect(slugifyTitle('Hello, World! / Café #1')).toBe('hello-world-cafe-1');
    const next = createUniqueFilenameGenerator();
    const ts = new Date('2026-10-05T12:00:00Z').getTime();
    expect(next('My Chat', ts, 'md')).toBe('2026-10-05_my-chat.md');
    expect(next('My Chat', ts, 'md')).toBe('2026-10-05_my-chat-2.md');
  });

  it('formats Markdown with YAML frontmatter, optional thinking, and citations', () => {
    const withThinking = formatChatToMarkdown(sample, {
      format: 'markdown',
      includeThinking: true,
      downloadImages: false,
    });
    expect(withThinking).toContain('---\ntitle: "TypeScript IndexedDB migration pattern"');
    expect(withThinking).toContain('gem: "Coding Partner"');
    expect(withThinking).toContain('<summary>Thinking process</summary>');
    expect(withThinking).toContain('**Sources:**');
    expect(withThinking).toContain('IndexedDB API — MDN Web Docs');

    const withoutThinking = formatChatToMarkdown(sample, {
      format: 'markdown',
      includeThinking: false,
      downloadImages: false,
    });
    expect(withoutThinking).not.toContain('Thinking process');
  });

  it('formats structured JSON respecting thinking toggle', () => {
    const jsonStr = formatChatToJson(sample, {
      format: 'json',
      includeThinking: false,
      downloadImages: false,
    });
    const parsed = JSON.parse(jsonStr);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.chat.id).toBe(sample.id);
    expect(parsed.chat.turns).toHaveLength(2);
    expect(parsed.chat.turns[0].model.thinking).toBeUndefined();
  });

  it('formats Gmail-ready inline-styled HTML and strips unsafe script tags', async () => {
    const malicious = {
      ...sample,
      turns: [
        {
          ...sample.turns[0],
          modelText: 'Safe text <script>alert("xss")</script> and **bold**',
        },
      ],
    };
    const emailFrag = await buildRichChatHtmlFragment(malicious, {
      includeThinking: false,
      forEmailClipboard: true,
    });
    expect(emailFrag).toContain('style="');
    expect(emailFrag).toContain('<strong>bold</strong>');
    expect(emailFrag).not.toContain('<script>');

    const standalone = await formatChatToStandaloneHtml(sample, {
      format: 'html',
      includeThinking: true,
      downloadImages: false,
    });
    expect(standalone).toContain('<!doctype html>');
    expect(standalone).toContain('@media print');
    expect(standalone).toContain('<details');
  });
});
