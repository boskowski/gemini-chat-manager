export interface ParsedQuery {
  raw: string;
  isEmpty: boolean;
  regexMode: boolean;
  regex?: RegExp;
  regexError?: string;
  includeTerms: string[]; // lowercased words & exact phrases
  excludeTerms: string[]; // lowercased excluded words & phrases
  highlightPatterns: string[]; // regex-safe patterns for highlighting matches
}

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parses a search query in either:
 * - Standard mode: supports "exact phrases", -"excluded phrases", -exclude terms, and normal terms.
 * - Regex mode: compiles a case-insensitive regular expression safely.
 */
export function parseSearchQuery(raw: string, regexMode: boolean): ParsedQuery {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      raw,
      isEmpty: true,
      regexMode,
      includeTerms: [],
      excludeTerms: [],
      highlightPatterns: [],
    };
  }

  if (regexMode) {
    try {
      const regex = new RegExp(trimmed, 'gi');
      return {
        raw,
        isEmpty: false,
        regexMode: true,
        regex,
        includeTerms: [],
        excludeTerms: [],
        highlightPatterns: [trimmed],
      };
    } catch (err) {
      return {
        raw,
        isEmpty: false,
        regexMode: true,
        regexError: err instanceof Error ? err.message : 'Invalid regular expression',
        includeTerms: [],
        excludeTerms: [],
        highlightPatterns: [],
      };
    }
  }

  const includeTerms: string[] = [];
  const excludeTerms: string[] = [];

  // Tokenize: optional leading '-', followed by either "quoted phrase" or non-whitespace token
  const tokenRe = /(-?)"([^"]+)"|(-?)(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(trimmed)) !== null) {
    const isNegated = (match[1] ?? match[3]) === '-';
    const value = (match[2] ?? match[4] ?? '').trim().toLowerCase();
    if (!value) continue;

    if (isNegated) {
      excludeTerms.push(value);
    } else {
      includeTerms.push(value);
    }
  }

  const highlightPatterns = includeTerms
    .filter((t) => t.length > 0)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex);

  return {
    raw,
    isEmpty: includeTerms.length === 0 && excludeTerms.length === 0,
    regexMode: false,
    includeTerms,
    excludeTerms,
    highlightPatterns,
  };
}

export function buildHighlightRegex(parsed: ParsedQuery): RegExp | null {
  if (parsed.isEmpty || parsed.regexError) return null;
  if (parsed.regexMode) {
    if (!parsed.raw.trim()) return null;
    try {
      return new RegExp(parsed.raw.trim(), 'gi');
    } catch {
      return null;
    }
  }
  if (parsed.highlightPatterns.length === 0) return null;
  try {
    return new RegExp(`(${parsed.highlightPatterns.join('|')})`, 'gi');
  } catch {
    return null;
  }
}
