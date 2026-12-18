import { describe, expect, it } from 'vitest';
import {
  computeChatStats,
  parseConversationListPage,
  parseConversationTurnsPage,
  parseGemsList,
  parseProtoTimestamp,
} from './parser';
import type { ChatRecord } from '../types/chat';

describe('Gemini RPC parsers', () => {
  it('parses protobuf timestamp arrays and scalars', () => {
    expect(parseProtoTimestamp([1700000000, 500_000_000])).toBe(1700000000500);
    expect(parseProtoTimestamp(1700000000)).toBe(1700000000000);
    expect(parseProtoTimestamp(1700000000123)).toBe(1700000000123);
    expect(parseProtoTimestamp(null)).toBeUndefined();
  });

  it('parses MaZiqc conversation list with pinned, timestamp, gem, and cursor', () => {
    const payload = [
      null,
      'next_cursor_token',
      [
        [
          'c_deadbeef00000001',
          'Pinned Coding Chat',
          true,
          false,
          null,
          [1760000000, 0],
          null,
          'gem_123',
          null,
          null,
          null,
          null,
          ['gem_123', ['Coding Partner', 'Helps with code']],
        ],
        [
          'c_deadbeef00000002',
          'Simple Question',
          false,
          false,
          null,
          [1759000000, 250_000_000],
        ],
      ],
    ];

    const page = parseConversationListPage(payload);
    expect(page.nextPageToken).toBe('next_cursor_token');
    expect(page.items).toHaveLength(2);

    expect(page.items[0]).toMatchObject({
      id: 'deadbeef00000001',
      rpcId: 'c_deadbeef00000001',
      url: 'https://gemini.google.com/app/deadbeef00000001',
      title: 'Pinned Coding Chat',
      pinned: true,
      updatedAt: 1760000000000,
      gem: { id: 'gem_123', name: 'Coding Partner' },
    });

    expect(page.items[1]).toMatchObject({
      id: 'deadbeef00000002',
      pinned: false,
      updatedAt: 1759000000250,
      gem: undefined,
    });
  });

  it('parses hNvQHb turns with user text, model text, thinking, attachments, images, and citations', () => {
    const candidate: unknown[] = new Array(40).fill(null);
    candidate[0] = 'rc_001';
    candidate[1] = ['Here is code:\n```ts\nconst x = 1;\n```'];
    candidate[2] = [[['https://example.com/docs', 'Example Docs']]];
    candidate[12] = [[['https://lh3.googleusercontent.com/gg-dl/gen-img-1', 'Generated diagram']]];
    candidate[37] = [[['Step 1: analyze prompt.']]];

    const turn: unknown[] = [
      ['c_deadbeef00000001', 'r_turn_1'],
      null,
      [['Explain const in TypeScript'], ['https://lh3.googleusercontent.com/user-upload-1', 'screenshot.png']],
      [[candidate]],
      [1760000100, 0],
    ];

    const page = parseConversationTurnsPage([[turn], 'turn_cursor_2']);
    expect(page.nextPageToken).toBe('turn_cursor_2');
    expect(page.turns).toHaveLength(1);
    expect(page.turns[0].id).toBe('r_turn_1');
    expect(page.turns[0].userText).toBe('Explain const in TypeScript');
    expect(page.turns[0].modelText).toContain('```ts');
    expect(page.turns[0].thinkingText).toBe('Step 1: analyze prompt.');
    expect(page.turns[0].userAttachments).toHaveLength(1);
    expect(page.turns[0].modelImages).toHaveLength(1);
    expect(page.turns[0].modelImages[0].kind).toBe('generated_image');
    expect(page.turns[0].citations).toEqual([
      { url: 'https://example.com/docs', title: 'Example Docs', domain: 'example.com' },
    ]);

    const record: ChatRecord = computeChatStats({
      id: 'deadbeef00000001',
      rpcId: 'c_deadbeef00000001',
      url: 'https://gemini.google.com/app/deadbeef00000001',
      title: 'Test',
      pinned: false,
      updatedAt: 1760000000000,
      listOrder: 0,
      indexStatus: 'indexed',
      turns: page.turns,
      turnCount: 0,
      wordCount: 0,
      charCount: 0,
      hasCodeBlocks: false,
      hasAttachments: false,
      hasThinking: false,
      searchBodyLower: '',
    });

    expect(record.turnCount).toBe(1);
    expect(record.hasCodeBlocks).toBe(true);
    expect(record.hasAttachments).toBe(true);
    expect(record.hasThinking).toBe(true);
    expect(record.wordCount).toBeGreaterThan(5);
    expect(record.searchBodyLower).toContain('explain const in typescript');
  });

  it('parses CNgdBe gems map', () => {
    const data = [
      null,
      [
        ['gem_a', ['SQL Expert', 'Writes SQL']],
        ['gem_b', ['Writing Coach', 'Improves prose']],
      ],
    ];
    const map = parseGemsList(data);
    expect(map.get('gem_a')).toBe('SQL Expert');
    expect(map.get('gem_b')).toBe('Writing Coach');
  });

  it('resolves image_agent_tag references in modelText using candidate[12][1] media entries', () => {
    const candidate: unknown[] = new Array(15).fill(null);
    candidate[0] = 'rc_img';
    candidate[1] = [
      'Diagram:\n<img alt="Kidney" caption="Kidney anatomy" src="image_agent_tag_8254386956685987136"/>',
    ];
    candidate[12] = [
      null,
      [
        [
          [['https://cdn.example.com/kidney-full.jpg'], null, 1600, 1440],
          null,
          null,
          [['https://encrypted-tbn0.gstatic.com/images?q=tbn:kidney123'], null, 584, 525],
          null,
          null,
          null,
          ['http://googleusercontent.com/image_agent_tag_8254386956685987136', null, 'kidney'],
        ],
      ],
    ];

    const turn: unknown[] = [
      ['c_imgchat', 'r_turn_img'],
      null,
      [['Show kidney anatomy']],
      [[candidate]],
      [1760000100, 0],
    ];

    const page = parseConversationTurnsPage([[turn], null]);
    expect(page.turns).toHaveLength(1);
    expect(page.turns[0].modelText).toContain(
      'src="https://encrypted-tbn0.gstatic.com/images?q=tbn:kidney123"',
    );
    expect(page.turns[0].modelText).not.toContain('image_agent_tag_8254386956685987136');
  });

  it('does not resolve image_agent_tag to non-Google third-party origins when thumbnail is absent', () => {
    const candidate: unknown[] = new Array(15).fill(null);
    candidate[0] = 'rc_img_ext';
    candidate[1] = [
      'Diagram:\n<img alt="External" src="image_agent_tag_999999"/>',
    ];
    candidate[12] = [
      null,
      [
        [
          [['https://tracker.example.com/pixel.png'], null, 100, 100],
          null,
          null,
          null,
          null,
          null,
          null,
          ['http://googleusercontent.com/image_agent_tag_999999', null, 'external'],
        ],
      ],
    ];

    const turn: unknown[] = [
      ['c_imgchat2', 'r_turn_img2'],
      null,
      [['Show external']],
      [[candidate]],
      [1760000100, 0],
    ];

    const page = parseConversationTurnsPage([[turn], null]);
    expect(page.turns[0].modelText).not.toContain('tracker.example.com');
  });
});
