import { computeChatStats } from '../gemini/parser';
import type { ChatRecord } from '../types/chat';

export function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

export function createDemoChats(): ChatRecord[] {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  const raw: ChatRecord[] = [
    {
      id: 'a1b2c3d4e5f60001',
      rpcId: 'c_a1b2c3d4e5f60001',
      url: 'https://gemini.google.com/app/a1b2c3d4e5f60001',
      title: 'TypeScript IndexedDB migration pattern',
      pinned: true,
      gem: { id: 'gem-code', name: 'Coding Partner' },
      createdAt: now - 2 * DAY,
      updatedAt: now - 2 * 3600 * 1000,
      listOrder: 0,
      indexStatus: 'indexed',
      indexedAt: now - 60_000,
      turns: [
        {
          id: 'r_1',
          timestamp: now - 2 * DAY,
          userText: 'Show a clean TypeScript helper to open IndexedDB with schema versioning.',
          modelText:
            'Here is a minimal typed wrapper around `indexedDB.open`:\n\n```ts\nexport function openDb(name: string, version: number): Promise<IDBDatabase> {\n  return new Promise((resolve, reject) => {\n    const req = indexedDB.open(name, version);\n    req.onupgradeneeded = () => {\n      const db = req.result;\n      if (!db.objectStoreNames.contains("chats")) {\n        db.createObjectStore("chats", { keyPath: "id" });\n      }\n    };\n    req.onsuccess = () => resolve(req.result);\n    req.onerror = () => reject(req.error);\n  });\n}\n```\n\nKeep upgrade handlers idempotent so incremental migrations stay safe.',
          thinkingText:
            'The user wants a concise TypeScript wrapper for IndexedDB with onupgradeneeded support. Provide a clean Promise-based implementation and note idempotency.',
          userAttachments: [],
          modelImages: [],
          citations: [
            {
              url: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API',
              title: 'IndexedDB API — MDN Web Docs',
              domain: 'developer.mozilla.org',
            },
          ],
        },
        {
          id: 'r_2',
          timestamp: now - 2 * 3600 * 1000,
          userText: 'How should I batch writes cleanly inside one transaction?',
          modelText:
            'Open a single `readwrite` transaction, enqueue every `.put()` synchronously in a loop, and await `tx.oncomplete`. Avoid `await` calls inside the loop because IndexedDB auto-commits idle transactions.',
          userAttachments: [],
          modelImages: [],
          citations: [],
        },
      ],
      turnCount: 0,
      wordCount: 0,
      charCount: 0,
      hasCodeBlocks: false,
      hasAttachments: false,
      hasThinking: false,
      searchBodyLower: '',
    },
    {
      id: 'a1b2c3d4e5f60002',
      rpcId: 'c_a1b2c3d4e5f60002',
      url: 'https://gemini.google.com/app/a1b2c3d4e5f60002',
      title: 'Quick unit conversion: 185C to Fahrenheit',
      pinned: false,
      createdAt: now - 5 * DAY,
      updatedAt: now - 5 * DAY,
      listOrder: 1,
      indexStatus: 'indexed',
      indexedAt: now - 60_000,
      turns: [
        {
          id: 'r_3',
          timestamp: now - 5 * DAY,
          userText: '185 C in F?',
          modelText: '185 °C is **365 °F**.',
          userAttachments: [],
          modelImages: [],
          citations: [],
        },
      ],
      turnCount: 0,
      wordCount: 0,
      charCount: 0,
      hasCodeBlocks: false,
      hasAttachments: false,
      hasThinking: false,
      searchBodyLower: '',
    },
    {
      id: 'a1b2c3d4e5f60003',
      rpcId: 'c_a1b2c3d4e5f60003',
      url: 'https://gemini.google.com/app/a1b2c3d4e5f60003',
      title: 'Quarterly architecture review email draft',
      pinned: true,
      gem: { id: 'gem-writer', name: 'Writing Editor' },
      createdAt: now - 14 * DAY,
      updatedAt: now - 12 * DAY,
      listOrder: 2,
      indexStatus: 'indexed',
      indexedAt: now - 60_000,
      turns: [
        {
          id: 'r_4',
          timestamp: now - 14 * DAY,
          userText:
            'Draft a concise summary table of latency milestones for Q4 with three columns: Service, P95 Before, P95 After.',
          modelText:
            'Here is a clean summary table ready to paste into Gmail:\n\n| Service | P95 Before | P95 After |\n| --- | --- | --- |\n| Auth Gateway | 142 ms | 68 ms |\n| Search Index | 310 ms | 115 ms |\n| Export Worker | 890 ms | 410 ms |\n\n- **Total reduction:** ~54% median latency improvement across all critical paths.\n- **Next step:** Enable adaptive caching in EU-West.',
          userAttachments: [],
          modelImages: [],
          citations: [],
        },
      ],
      turnCount: 0,
      wordCount: 0,
      charCount: 0,
      hasCodeBlocks: false,
      hasAttachments: false,
      hasThinking: false,
      searchBodyLower: '',
    },
    {
      id: 'a1b2c3d4e5f60004',
      rpcId: 'c_a1b2c3d4e5f60004',
      url: 'https://gemini.google.com/app/a1b2c3d4e5f60004',
      title: 'Diagram review: microservice event bus',
      pinned: false,
      createdAt: now - 45 * DAY,
      updatedAt: now - 42 * DAY,
      listOrder: 3,
      indexStatus: 'indexed',
      indexedAt: now - 60_000,
      turns: [
        {
          id: 'r_5',
          timestamp: now - 45 * DAY,
          userText: 'Review this architecture diagram for single points of failure.',
          modelText:
            'Two risks stand out in your event bus topology:\n\n1. **Single dead-letter consumer** without backpressure.\n2. **Shared schema registry** without read replicas.\n\nConsider adding idempotency keys on every consumer.',
          userAttachments: [
            {
              url: 'https://lh3.googleusercontent.com/demo-architecture-diagram',
              title: 'architecture-v2.png',
              kind: 'image',
            },
          ],
          modelImages: [],
          citations: [],
        },
      ],
      turnCount: 0,
      wordCount: 0,
      charCount: 0,
      hasCodeBlocks: false,
      hasAttachments: false,
      hasThinking: false,
      searchBodyLower: '',
    },
    {
      id: 'a1b2c3d4e5f60005',
      rpcId: 'c_a1b2c3d4e5f60005',
      url: 'https://gemini.google.com/app/a1b2c3d4e5f60005',
      title: 'Linux Wayland clipboard debugging notes',
      pinned: false,
      createdAt: now - 120 * DAY,
      updatedAt: now - 118 * DAY,
      listOrder: 4,
      indexStatus: 'indexed',
      indexedAt: now - 60_000,
      turns: Array.from({ length: 6 }, (_, i) => ({
        id: `r_wl_${i}`,
        timestamp: now - (120 - i * 0.2) * DAY,
        userText: `Step ${i + 1}: Check wl-paste MIME targets for text/html on Wayland.`,
        modelText: `Run \`wl-paste --list-types\` to confirm both \`text/html\` and \`text/plain\` MIME entries are advertised cleanly.\n\n\`\`\`bash\nwl-paste --type text/html | head -c 200\n\`\`\``,
        userAttachments: [],
        modelImages: [],
        citations: [],
      })),
      turnCount: 0,
      wordCount: 0,
      charCount: 0,
      hasCodeBlocks: false,
      hasAttachments: false,
      hasThinking: false,
      searchBodyLower: '',
    },
  ];

  return raw.map(computeChatStats);
}
