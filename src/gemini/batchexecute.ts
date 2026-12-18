export interface GeminiSession {
  at: string; // SNlM0e XSRF token
  fSid: string; // FdrFJe session id
  bl: string; // cfb2h build label
  hl: string;
  fetchedAt: number;
}

export class GeminiAuthError extends Error {
  constructor(message = 'Not signed in to Gemini in this browser profile.') {
    super(message);
    this.name = 'GeminiAuthError';
  }
}

export class GeminiRpcError extends Error {
  readonly status?: number;
  readonly code?: number;
  readonly bardCode?: number;
  readonly rpcId: string;
  readonly retryable: boolean;

  constructor(
    rpcId: string,
    message: string,
    options?: { status?: number; code?: number; bardCode?: number; retryable?: boolean },
  ) {
    super(message);
    this.name = 'GeminiRpcError';
    this.rpcId = rpcId;
    this.status = options?.status;
    this.code = options?.code;
    this.bardCode = options?.bardCode;
    this.retryable = options?.retryable ?? false;
  }
}

let reqIdCounter = Math.floor(100000 + Math.random() * 800000);

function nextReqId(): string {
  reqIdCounter += 100000;
  return String(reqIdCounter);
}

/**
 * Encodes a single batchexecute RPC call into URL-encoded form body.
 */
export function buildBatchExecuteBody(
  rpcId: string,
  payload: unknown[],
  atToken: string,
): string {
  const innerJson = JSON.stringify(payload);
  const fReq = JSON.stringify([[[rpcId, innerJson, null, 'generic']]]);
  const params = new URLSearchParams();
  params.set('f.req', fReq);
  params.set('at', atToken);
  return params.toString();
}

/**
 * Parses Google's anti-XSSI length-prefixed batchexecute response stream
 * and extracts the parsed JSON payload for the matching rpcId.
 */
export function parseBatchExecuteResponse(rawText: string, expectedRpcId: string): unknown {
  // Strip Google anti-XSSI prefix )]}'
  let cleaned = rawText.replace(/^\)\]\}'\s*/, '');
  if (!cleaned.trim()) {
    throw new GeminiRpcError(expectedRpcId, 'Empty batchexecute response');
  }

  const envelopes: unknown[] = [];
  const lines = cleaned.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Length-prefixed chunks have an integer line followed by JSON on the next line
    if (/^\d+$/.test(line)) {
      continue;
    }

    if (line.startsWith('[')) {
      try {
        const parsed = JSON.parse(line);
        if (Array.isArray(parsed)) {
          envelopes.push(parsed);
        }
      } catch {
        // Might be multi-line or trailing garbage; ignore and continue scanning
      }
    }
  }

  // Fallback: try parsing entire cleaned body as a single JSON array
  if (envelopes.length === 0) {
    try {
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed)) {
        envelopes.push(parsed);
      }
    } catch {
      throw new GeminiRpcError(expectedRpcId, 'Failed to parse batchexecute envelope');
    }
  }

  for (const envelope of envelopes) {
    if (!Array.isArray(envelope)) continue;
    for (const entry of envelope) {
      if (!Array.isArray(entry)) continue;
      // Standard wrb.fr envelope: ["wrb.fr", "<rpcId>", "<jsonString|null>", null, null, [errorCode]?]
      if (entry[0] === 'wrb.fr' && entry[1] === expectedRpcId) {
        const errorInfo = entry[5];
        if (Array.isArray(errorInfo) && errorInfo.length > 0 && entry[2] == null) {
          const code = Number(errorInfo[0]);
          if (code === 16 || code === 7) {
            throw new GeminiAuthError('Gemini session expired or unauthorized.');
          }
          // Extract optional BardErrorInfo code: [code, null, [["type.../BardErrorInfo", [bardCode, null, msg]]]]
          let bardCode: number | undefined;
          if (Array.isArray(errorInfo[2])) {
            for (const detail of errorInfo[2]) {
              if (
                Array.isArray(detail) &&
                Array.isArray(detail[1]) &&
                typeof detail[1][0] === 'number'
              ) {
                bardCode = detail[1][0];
                break;
              }
            }
          }
          const suffix = bardCode !== undefined ? ` (${bardCode})` : '';
          throw new GeminiRpcError(
            expectedRpcId,
            `Gemini RPC returned error code ${String(code)}${suffix}`,
            {
              code,
              bardCode,
              // gRPC transient codes: 4=DEADLINE_EXCEEDED, 8=RESOURCE_EXHAUSTED, 13=INTERNAL, 14=UNAVAILABLE
              retryable: code === 4 || code === 8 || code === 13 || code === 14,
            },
          );
        }

        const dataStr = entry[2];
        if (dataStr === null || dataStr === undefined || dataStr === '') {
          return null;
        }
        if (typeof dataStr === 'string') {
          try {
            return JSON.parse(dataStr);
          } catch {
            return dataStr;
          }
        }
        return dataStr;
      }

      // Generic error envelope: ["er", "<rpcId>", ..., statusCode]
      if (entry[0] === 'er' && entry[1] === expectedRpcId) {
        const code = typeof entry[5] === 'number' ? entry[5] : undefined;
        if (code === 401 || code === 403) {
          throw new GeminiAuthError('Gemini session expired or unauthorized.');
        }
        throw new GeminiRpcError(
          expectedRpcId,
          `Gemini RPC error (${code ?? 'unknown'})`,
          { status: code, retryable: code === 429 || (code !== undefined && code >= 500) },
        );
      }
    }
  }

  // Some void mutations (like delete/pin) return only ["di", ...] / ["e", ...] with no wrb.fr payload
  for (const envelope of envelopes) {
    if (Array.isArray(envelope) && envelope.some((e) => Array.isArray(e) && e[0] === 'e')) {
      return null;
    }
  }

  throw new GeminiRpcError(expectedRpcId, `No response entry found for RPC ${expectedRpcId}`);
}

export async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface RpcCallOptions {
  signal?: AbortSignal;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Executes a Gemini BardChatUi batchexecute RPC with adaptive backoff ONLY on 429/5xx.
 */
export async function executeBatchRpc(
  session: GeminiSession,
  rpcId: string,
  payload: unknown[],
  options: RpcCallOptions = {},
): Promise<unknown> {
  const maxRetries = options.maxRetries ?? 3;
  const fetchFn = options.fetchImpl ?? fetch;

  let attempt = 0;
  let backoffMs = 800;

  while (true) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const query = new URLSearchParams({
      rpcids: rpcId,
      'source-path': '/app',
      bl: session.bl,
      'f.sid': session.fSid,
      hl: session.hl || 'en',
      _reqid: nextReqId(),
      rt: 'c',
    });

    const url = `https://gemini.google.com/_/BardChatUi/data/batchexecute?${query.toString()}`;
    const body = buildBatchExecuteBody(rpcId, payload, session.at);

    let res: Response;
    try {
      res = await fetchFn(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
          'X-Same-Domain': '1',
        },
        body,
        signal: options.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (attempt < maxRetries) {
        attempt++;
        await sleepWithAbort(backoffMs, options.signal);
        backoffMs = Math.min(backoffMs * 2, 10000);
        continue;
      }
      throw new GeminiRpcError(
        rpcId,
        err instanceof Error ? err.message : 'Network error calling Gemini',
        { retryable: true },
      );
    }

    if (res.status === 401 || res.status === 403) {
      throw new GeminiAuthError('Gemini session expired. Sign in to gemini.google.com.');
    }

    if (res.status === 429 || res.status >= 500) {
      if (attempt < maxRetries) {
        attempt++;
        const retryAfter = Number(res.headers.get('retry-after'));
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 15000)
            : backoffMs + Math.floor(Math.random() * 350);
        await sleepWithAbort(waitMs, options.signal);
        backoffMs = Math.min(backoffMs * 2, 12000);
        continue;
      }
      throw new GeminiRpcError(rpcId, `Gemini HTTP ${res.status}`, {
        status: res.status,
        retryable: true,
      });
    }

    if (!res.ok) {
      throw new GeminiRpcError(rpcId, `Gemini HTTP ${res.status}`, { status: res.status });
    }

    const text = await res.text();
    // Detect redirect to Google sign-in HTML page
    if (text.includes('accounts.google.com/ServiceLogin') || text.startsWith('<!doctype html>')) {
      throw new GeminiAuthError('Gemini session is signed out.');
    }

    try {
      return parseBatchExecuteResponse(text, rpcId);
    } catch (err) {
      if (err instanceof GeminiRpcError && err.retryable && attempt < maxRetries) {
        attempt++;
        await sleepWithAbort(backoffMs, options.signal);
        backoffMs = Math.min(backoffMs * 2, 10000);
        continue;
      }
      throw err;
    }
  }
}
