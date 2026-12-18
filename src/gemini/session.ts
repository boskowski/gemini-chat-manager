import { GeminiAuthError, type GeminiSession } from './batchexecute';

const GEMINI_APP_URL = 'https://gemini.google.com/app';
const SESSION_TTL_MS = 10 * 60 * 1000; // 10 minutes

let cachedSession: GeminiSession | null = null;

function extractWizKey(html: string, key: string): string | null {
  // Matches "KEY":"VALUE" inside WIZ_global_data JSON blob
  const pattern = new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`);
  const match = html.match(pattern);
  if (match && match[1]) {
    try {
      return JSON.parse(`"${match[1]}"`) as string;
    } catch {
      return match[1];
    }
  }
  return null;
}

export function extractSessionFromHtml(html: string): GeminiSession {
  const at = extractWizKey(html, 'SNlM0e');
  const fSid = extractWizKey(html, 'FdrFJe') ?? '';
  const bl = extractWizKey(html, 'cfb2h') ?? '';
  const hl = extractWizKey(html, 'oPEP7c') ? 'en' : (extractWizKey(html, 'TuX5cc') ?? 'en');

  if (!at) {
    throw new GeminiAuthError(
      'No active Gemini session found. Sign in at https://gemini.google.com/app in this browser profile.',
    );
  }

  return {
    at,
    fSid,
    bl,
    hl,
    fetchedAt: Date.now(),
  };
}

export async function getGeminiSession(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<GeminiSession> {
  const now = Date.now();
  if (
    !options?.forceRefresh &&
    cachedSession &&
    now - cachedSession.fetchedAt < SESSION_TTL_MS
  ) {
    return cachedSession;
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const res = await fetchFn(GEMINI_APP_URL, {
    method: 'GET',
    credentials: 'include',
    redirect: 'follow',
    signal: options?.signal,
  });

  if (res.url && res.url.includes('accounts.google.com')) {
    cachedSession = null;
    throw new GeminiAuthError(
      'Not signed in to Gemini. Open https://gemini.google.com/app in your browser and sign in.',
    );
  }

  if (!res.ok) {
    throw new Error(`Failed to reach gemini.google.com (HTTP ${res.status})`);
  }

  const html = await res.text();
  const session = extractSessionFromHtml(html);
  cachedSession = session;
  return session;
}

export function clearCachedSession(): void {
  cachedSession = null;
}
