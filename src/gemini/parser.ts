import type {
  ChatAttachment,
  ChatCitation,
  ChatGemInfo,
  ChatRecord,
  ChatTurn,
} from '../types/chat';

export interface ParsedConversationItem {
  id: string;
  rpcId: string;
  url: string;
  title: string;
  pinned: boolean;
  hidden: boolean;
  updatedAt?: number;
  gem?: ChatGemInfo;
}

export interface ParsedConversationListPage {
  items: ParsedConversationItem[];
  nextPageToken: string | null;
}

export interface ParsedTurnsPage {
  turns: ChatTurn[];
  nextPageToken: string | null;
}

export function normalizeChatId(rawId: string): { id: string; rpcId: string } {
  const trimmed = rawId.trim();
  if (trimmed.startsWith('c_')) {
    return { id: trimmed.slice(2), rpcId: trimmed };
  }
  return { id: trimmed, rpcId: `c_${trimmed}` };
}

/**
 * Parses a protobuf Timestamp array [seconds, nanos] or scalar epoch seconds/ms.
 */
export function parseProtoTimestamp(value: unknown): number | undefined {
  if (Array.isArray(value) && value.length >= 1) {
    const sec = Number(value[0]);
    const nanos = value.length >= 2 ? Number(value[1]) : 0;
    if (Number.isFinite(sec) && sec > 1_000_000_000) {
      return sec * 1000 + (Number.isFinite(nanos) ? Math.floor(nanos / 1_000_000) : 0);
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 1_000_000_000_000) return value; // ms
    if (value > 1_000_000_000) return value * 1000; // sec
  }
  return undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asBool(value: unknown): boolean {
  return value === true || value === 1;
}

/**
 * Parses MaZiqc (ListConversations) response payload.
 * Verified against BardFrontendService.ListConversations:
 *   res[1] (field 2) = nextPageToken
 *   res[2] (field 3) = array of Conversation protos (_.TK):
 *     item[0] (field 1)  = conversationId ("c_...")
 *     item[1] (field 2)  = title
 *     item[2] (field 3)  = pinned
 *     item[3] (field 4)  = hidden
 *     item[5] (field 6)  = timestamp [seconds, nanos]
 *     item[7] (field 8)  = botId / gemId (unless field 14 item[13] marks a project)
 *     item[12] (field 13) = botMetadata (_.qH): [botId, [botName, ...], ...]
 */
export function parseConversationListPage(data: unknown): ParsedConversationListPage {
  if (!Array.isArray(data)) {
    return { items: [], nextPageToken: null };
  }

  const nextPageToken = asString(data[1]) ?? null;

  // Usually at data[2], fallback to data[0] if Google wraps differently
  let rawList: unknown[] = [];
  if (Array.isArray(data[2])) {
    rawList = data[2];
  } else if (Array.isArray(data[0]) && Array.isArray(data[0][0])) {
    rawList = data[0];
  }

  const items: ParsedConversationItem[] = [];
  const seen = new Set<string>();

  for (const entry of rawList) {
    if (!Array.isArray(entry)) continue;
    const rawId = asString(entry[0]);
    if (!rawId) continue;

    const { id, rpcId } = normalizeChatId(rawId);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const title = asString(entry[1]) ?? 'Untitled chat';
    const pinned = asBool(entry[2]);
    const hidden = asBool(entry[3]);

    // Timestamp normally at entry[5] ([seconds, nanos]); fallback scan nearby indices
    let updatedAt = parseProtoTimestamp(entry[5]);
    if (updatedAt === undefined) {
      for (const idx of [4, 6, 8, 9, 10]) {
        const ts = parseProtoTimestamp(entry[idx]);
        if (ts !== undefined) {
          updatedAt = ts;
          break;
        }
      }
    }

    // Gem / bot metadata: field 8 (entry[7]) = gemId unless field 14 (entry[13]) is set (projectId)
    // field 13 (entry[12]) = _.qH botMetadata: [id, [name, description, ...], ...]
    let gem: ChatGemInfo | undefined;
    const isProject = entry[13] !== null && entry[13] !== undefined && entry[13] !== false && entry[13] !== 0;
    const botMeta = Array.isArray(entry[12]) ? entry[12] : undefined;
    const rawGemId = !isProject ? asString(entry[7]) : undefined;
    const metaGemId = botMeta ? asString(botMeta[0]) : undefined;
    const metaGemName =
      botMeta && Array.isArray(botMeta[1]) ? asString(botMeta[1][0]) : undefined;

    if (rawGemId || metaGemId) {
      gem = {
        id: metaGemId ?? rawGemId!,
        name: metaGemName,
      };
    }

    items.push({
      id,
      rpcId,
      url: `https://gemini.google.com/app/${id}`,
      title,
      pinned,
      hidden,
      updatedAt,
      gem,
    });
  }

  return { items, nextPageToken };
}

/**
 * Parses CNgdBe (ListBots) response to map Gem IDs -> human-readable Gem names.
 */
export function parseGemsList(data: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!Array.isArray(data)) return map;

  const visit = (node: unknown, depth: number): void => {
    if (depth > 6 || !Array.isArray(node)) return;
    // _.qH shape: [botId (string), [name (string), description, ...], ...]
    if (
      typeof node[0] === 'string' &&
      node[0].length >= 4 &&
      !node[0].startsWith('http') &&
      Array.isArray(node[1]) &&
      typeof node[1][0] === 'string' &&
      node[1][0].length > 0 &&
      node[1][0].length < 120
    ) {
      if (!map.has(node[0])) {
        map.set(node[0], node[1][0]);
      }
    }
    for (const child of node) {
      if (Array.isArray(child)) {
        visit(child, depth + 1);
      }
    }
  };

  visit(data, 0);
  return map;
}

const IMAGE_URL_RE =
  /^https:\/\/(?:lh\d+\.googleusercontent\.com|encrypted-tbn\d*\.gstatic\.com|[\w-]+\.googleusercontent\.com|[\w-]+\.ggpht\.com)\//i;

function extractUserAttachments(userBlock: unknown): ChatAttachment[] {
  const attachments: ChatAttachment[] = [];
  const seen = new Set<string>();

  const scan = (node: unknown, depth: number): void => {
    if (depth > 8 || !Array.isArray(node)) return;
    for (let i = 0; i < node.length; i++) {
      const val = node[i];
      if (typeof val === 'string' && IMAGE_URL_RE.test(val) && !seen.has(val)) {
        seen.add(val);
        const title =
          (typeof node[i + 1] === 'string' && node[i + 1].length < 200 ? node[i + 1] : undefined) ??
          (typeof node[i - 1] === 'string' && !node[i - 1].startsWith('http') && node[i - 1].length < 200
            ? node[i - 1]
            : undefined);
        attachments.push({ url: val, title, kind: 'image' });
      } else if (Array.isArray(val)) {
        scan(val, depth + 1);
      }
    }
  };

  if (Array.isArray(userBlock)) {
    // Skip index 0 text query strings when scanning for attachment arrays
    for (let i = 1; i < userBlock.length; i++) {
      scan(userBlock[i], 0);
    }
  }
  return attachments;
}

function extractModelImages(candidate: unknown[]): ChatAttachment[] {
  const images: ChatAttachment[] = [];
  const seen = new Set<string>();

  const scan = (node: unknown, depth: number): void => {
    if (depth > 9 || !Array.isArray(node)) return;
    for (let i = 0; i < node.length; i++) {
      const val = node[i];
      if (typeof val === 'string' && IMAGE_URL_RE.test(val) && !seen.has(val)) {
        seen.add(val);
        const alt =
          typeof node[i + 1] === 'string' &&
          !node[i + 1].startsWith('http') &&
          node[i + 1].length > 0 &&
          node[i + 1].length < 240
            ? node[i + 1]
            : undefined;
        images.push({
          url: val,
          title: alt,
          kind: val.includes('/gg-dl/') || val.includes('rd-gg-dl') ? 'generated_image' : 'image',
        });
      } else if (Array.isArray(val)) {
        scan(val, depth + 1);
      }
    }
  };

  // Candidate[12] normally holds image/media attachments; also scan candidate[4] & candidate[12]..[15]
  for (const idx of [4, 12, 13, 14, 15]) {
    if (Array.isArray(candidate[idx])) {
      scan(candidate[idx], 0);
    }
  }
  return images;
}

function extractCitations(candidate: unknown[]): ChatCitation[] {
  const citations: ChatCitation[] = [];
  const seen = new Set<string>();

  const tryAdd = (url: string, title?: string): void => {
    if (!/^https?:\/\//i.test(url)) return;
    if (IMAGE_URL_RE.test(url)) return;
    if (url.includes('gemini.google.com') || url.includes('gstatic.com')) return;
    if (seen.has(url)) return;
    seen.add(url);
    let domain: string | undefined;
    try {
      domain = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      domain = undefined;
    }
    citations.push({ url, title, domain });
  };

  const scan = (node: unknown, depth: number): void => {
    if (depth > 8 || !Array.isArray(node)) return;
    for (let i = 0; i < node.length; i++) {
      const val = node[i];
      if (typeof val === 'string' && /^https?:\/\//i.test(val)) {
        const candidateTitle =
          (typeof node[i + 1] === 'string' &&
          !node[i + 1].startsWith('http') &&
          node[i + 1].length > 2 &&
          node[i + 1].length < 240
            ? node[i + 1]
            : undefined) ??
          (typeof node[i - 1] === 'string' &&
          !node[i - 1].startsWith('http') &&
          node[i - 1].length > 2 &&
          node[i - 1].length < 240
            ? node[i - 1]
            : undefined);
        tryAdd(val, candidateTitle);
      } else if (Array.isArray(val)) {
        scan(val, depth + 1);
      }
    }
  };

  // Citations/grounding typically live in candidate[2], candidate[12], candidate[16], candidate[27]
  for (const idx of [2, 16, 20, 27, 30]) {
    if (Array.isArray(candidate[idx])) {
      scan(candidate[idx], 0);
    }
  }
  return citations;
}

function extractThinkingText(candidate: unknown[]): string | undefined {
  // Known Gemini thinking trace location: candidate[37][0][0] (or nested strings inside candidate[37])
  const slot = candidate[37];
  if (!slot) return undefined;

  const chunks: string[] = [];
  const collect = (node: unknown, depth: number): void => {
    if (depth > 5) return;
    if (typeof node === 'string' && node.trim().length > 0) {
      chunks.push(node.trim());
    } else if (Array.isArray(node)) {
      for (const item of node) {
        collect(item, depth + 1);
      }
    }
  };
  collect(slot, 0);
  const joined = chunks.join('\n\n').trim();
  return joined.length > 0 ? joined : undefined;
}

function extractUserText(userBlock: unknown): string {
  if (!Array.isArray(userBlock)) return '';
  // Standard layout: turn[2][0] = [promptText, ...] or turn[2][0][0] = promptText
  const first = userBlock[0];
  if (typeof first === 'string') return first;
  if (Array.isArray(first)) {
    const parts: string[] = [];
    for (const item of first) {
      if (typeof item === 'string' && item.trim()) {
        parts.push(item);
      } else if (Array.isArray(item) && typeof item[0] === 'string' && item[0].trim()) {
        parts.push(item[0]);
      }
    }
    if (parts.length > 0) return parts.join('\n');
  }
  return '';
}

function extractImageAgentMap(candidate: unknown[]): Map<string, string> {
  const map = new Map<string, string>();
  const mediaSlot = candidate[12];
  if (!Array.isArray(mediaSlot)) return map;

  const IMAGE_AGENT_TAG_RE = /image_agent_tag_\d+/i;

  const visitEntry = (entry: unknown): void => {
    if (!Array.isArray(entry)) return;
    // Verified layout inside candidate[12][1]:
    //   entry[0][0][0] = original image HTTPS URL
    //   entry[3][0][0] = Google thumbnail HTTPS URL (encrypted-tbn0.gstatic.com)
    //   entry[7][0]    = "http://googleusercontent.com/image_agent_tag_<id>"
    const tagHolder = Array.isArray(entry[7]) ? asString(entry[7][0]) : undefined;
    const tagMatch = tagHolder?.match(IMAGE_AGENT_TAG_RE);
    if (tagMatch) {
      const thumbUrl =
        Array.isArray(entry[3]) && Array.isArray(entry[3][0]) ? asString(entry[3][0][0]) : undefined;
      const origUrl =
        Array.isArray(entry[0]) && Array.isArray(entry[0][0]) ? asString(entry[0][0][0]) : undefined;
      const resolved =
        (thumbUrl && /^https?:\/\//i.test(thumbUrl) ? thumbUrl : undefined) ??
        (origUrl && /^https?:\/\//i.test(origUrl) ? origUrl : undefined);
      if (resolved) {
        map.set(tagMatch[0], resolved);
      }
    }
  };

  if (Array.isArray(mediaSlot[1])) {
    for (const item of mediaSlot[1]) {
      visitEntry(item);
    }
  }

  return map;
}

function resolveImageAgentTags(modelText: string, tagMap: Map<string, string>): string {
  if (!modelText || !modelText.includes('image_agent_tag_')) return modelText;
  return modelText.replace(
    /(src\s*=\s*["'])(?:https?:\/\/googleusercontent\.com\/)?(image_agent_tag_\d+)(["'])/gi,
    (full, prefix: string, tagId: string, suffix: string) => {
      const resolved = tagMap.get(tagId);
      return resolved ? `${prefix}${resolved}${suffix}` : full;
    },
  );
}

function extractModelText(candidate: unknown[]): string {
  // Standard layout: candidate[1] = [markdownText, ...]
  const textSlot = candidate[1];
  let text = '';
  if (typeof textSlot === 'string') {
    text = textSlot;
  } else if (Array.isArray(textSlot)) {
    const parts = textSlot.filter((x): x is string => typeof x === 'string' && x.length > 0);
    if (parts.length > 0) text = parts.join('\n\n');
  }
  if (!text) return '';
  const tagMap = extractImageAgentMap(candidate);
  return resolveImageAgentTags(text, tagMap);
}

/**
 * Parses hNvQHb (ListConversationTurns) response payload.
 * Verified against BardFrontendService.ListConversationTurns:
 *   res[0] (field 1) = array of Turn protos (_.BH), typically reverse-chronological
 *   res[1] (field 2) = nextPageToken
 */
export function parseConversationTurnsPage(data: unknown): ParsedTurnsPage {
  if (!Array.isArray(data)) {
    return { turns: [], nextPageToken: null };
  }

  const rawTurns = Array.isArray(data[0]) ? data[0] : [];
  const nextPageToken = asString(data[1]) ?? null;
  const turns: ChatTurn[] = [];

  for (let i = 0; i < rawTurns.length; i++) {
    const raw = rawTurns[i];
    if (!Array.isArray(raw)) continue;

    // Turn ID: raw[0][1] ("r_...") or fallback index
    const header = Array.isArray(raw[0]) ? raw[0] : [];
    const turnId = asString(header[1]) ?? asString(header[0]) ?? `turn-${i}`;

    const userBlock = raw[2];
    const responseBlock = raw[3];

    const userText = extractUserText(userBlock);
    const userAttachments = extractUserAttachments(userBlock);

    let modelText = '';
    let thinkingText: string | undefined;
    let modelImages: ChatAttachment[] = [];
    let citations: ChatCitation[] = [];

    if (Array.isArray(responseBlock)) {
      const candidates = Array.isArray(responseBlock[0]) ? responseBlock[0] : [];
      // Pick first non-empty candidate (draft 0 is the active/selected draft)
      const primary = candidates.find((c) => Array.isArray(c)) as unknown[] | undefined;
      if (primary) {
        modelText = extractModelText(primary);
        thinkingText = extractThinkingText(primary);
        modelImages = extractModelImages(primary);
        citations = extractCitations(primary);
      }
    }

    // Timestamp may sit at raw[4] or raw[5]
    const timestamp =
      parseProtoTimestamp(raw[4]) ??
      parseProtoTimestamp(raw[5]) ??
      parseProtoTimestamp(raw[6]);

    // Skip completely empty structural turns
    if (!userText && !modelText && userAttachments.length === 0 && modelImages.length === 0) {
      continue;
    }

    turns.push({
      id: turnId,
      userText,
      modelText,
      thinkingText,
      timestamp,
      userAttachments,
      modelImages,
      citations,
    });
  }

  return { turns, nextPageToken };
}

/**
 * Recomputes derived statistics & search corpus on a ChatRecord after turns are loaded.
 */
export function computeChatStats(chat: ChatRecord): ChatRecord {
  const turns = chat.turns;
  const turnCount = turns.length;

  let hasCodeBlocks = false;
  let hasAttachments = false;
  let hasThinking = false;
  let charCount = chat.title.length;
  let wordCount = 0;
  const bodyParts: string[] = [];

  let earliestTs: number | undefined;
  let latestTs: number | undefined;

  for (const turn of turns) {
    if (turn.userText) {
      bodyParts.push(turn.userText);
      charCount += turn.userText.length;
      if (turn.userText.includes('```')) hasCodeBlocks = true;
    }
    if (turn.modelText) {
      bodyParts.push(turn.modelText);
      charCount += turn.modelText.length;
      if (turn.modelText.includes('```')) hasCodeBlocks = true;
    }
    if (turn.thinkingText && turn.thinkingText.trim().length > 0) {
      hasThinking = true;
    }
    if (turn.userAttachments.length > 0 || turn.modelImages.length > 0) {
      hasAttachments = true;
    }
    if (turn.timestamp !== undefined) {
      if (earliestTs === undefined || turn.timestamp < earliestTs) earliestTs = turn.timestamp;
      if (latestTs === undefined || turn.timestamp > latestTs) latestTs = turn.timestamp;
    }
  }

  const fullText = bodyParts.join('\n');
  const trimmed = fullText.trim();
  wordCount = trimmed ? trimmed.split(/\s+/).length : 0;

  return {
    ...chat,
    createdAt: earliestTs ?? chat.createdAt ?? chat.updatedAt,
    updatedAt: latestTs ?? chat.updatedAt,
    turnCount,
    wordCount,
    charCount,
    hasCodeBlocks,
    hasAttachments,
    hasThinking,
    searchBodyLower: fullText.toLowerCase(),
  };
}
