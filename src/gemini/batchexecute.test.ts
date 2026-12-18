import { describe, expect, it, vi } from 'vitest';
import {
  buildBatchExecuteBody,
  executeBatchRpc,
  GeminiAuthError,
  GeminiRpcError,
  parseBatchExecuteResponse,
  type GeminiSession,
} from './batchexecute';
import { extractSessionFromHtml } from './session';

describe('batchexecute transport', () => {
  it('double-encodes f.req and includes at token', () => {
    const body = buildBatchExecuteBody('MaZiqc', [50, null, [0, null, 1]], 'tok_123');
    const params = new URLSearchParams(body);
    expect(params.get('at')).toBe('tok_123');
    const parsedOuter = JSON.parse(params.get('f.req')!);
    expect(parsedOuter[0][0][0]).toBe('MaZiqc');
    expect(JSON.parse(parsedOuter[0][0][1])).toEqual([50, null, [0, null, 1]]);
  });

  it('parses anti-XSSI length-prefixed batchexecute stream', () => {
    const inner = JSON.stringify([null, 'cursor_2', [['c_abc123', 'Hello']]]);
    const envelope = JSON.stringify([['wrb.fr', 'MaZiqc', inner, null, null, null, 'generic']]);
    const raw = `)]}'\n\n${envelope.length}\n${envelope}\n25\n[["di",12],["e",4,null,null,100]]\n`;

    const result = parseBatchExecuteResponse(raw, 'MaZiqc');
    expect(result).toEqual([null, 'cursor_2', [['c_abc123', 'Hello']]]);
  });

  it('returns null for void mutation responses with only end envelope', () => {
    const raw = `)]}'\n\n25\n[["e",4,null,null,50]]\n`;
    expect(parseBatchExecuteResponse(raw, 'BU8M4c')).toBeNull();
  });

  it('throws GeminiAuthError on unauthenticated error code 16', () => {
    const envelope = JSON.stringify([['wrb.fr', 'MaZiqc', null, null, null, [16]]]);
    const raw = `)]}'\n\n${envelope.length}\n${envelope}\n`;
    expect(() => parseBatchExecuteResponse(raw, 'MaZiqc')).toThrow(GeminiAuthError);
  });

  it('extracts BardErrorInfo code onto GeminiRpcError', () => {
    const envelope = JSON.stringify([
      [
        'wrb.fr',
        'hNvQHb',
        null,
        null,
        null,
        [
          5,
          null,
          [
            [
              'type.googleapis.com/assistant.boq.bard.application.BardErrorInfo',
              [1167, null, "Couldn't load conversation. (1167)"],
            ],
          ],
        ],
      ],
    ]);
    const raw = `)]}'\n\n${envelope.length}\n${envelope}\n`;
    try {
      parseBatchExecuteResponse(raw, 'hNvQHb');
      expect.unreachable('Expected GeminiRpcError');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiRpcError);
      const rpcErr = err as GeminiRpcError;
      expect(rpcErr.code).toBe(5);
      expect(rpcErr.bardCode).toBe(1167);
      expect(rpcErr.retryable).toBe(false);
    }
  });

  it('retries automatically on HTTP 429 and succeeds', async () => {
    const session: GeminiSession = {
      at: 'at_token',
      fSid: '12345',
      bl: 'boq_test',
      hl: 'en',
      fetchedAt: Date.now(),
    };

    const envelope = JSON.stringify([['wrb.fr', 'MaZiqc', '["ok"]', null, null, null, 'generic']]);
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('Too Many Requests', { status: 429, headers: { 'retry-after': '0' } }),
      )
      .mockResolvedValueOnce(new Response(`)]}'\n\n${envelope.length}\n${envelope}\n`, { status: 200 }));

    const data = await executeBatchRpc(session, 'MaZiqc', [20], {
      fetchImpl: mockFetch,
      maxRetries: 2,
    });
    expect(data).toEqual(['ok']);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('throws GeminiRpcError on non-retryable 400 status', async () => {
    const session: GeminiSession = {
      at: 'at_token',
      fSid: '12345',
      bl: 'boq_test',
      hl: 'en',
      fetchedAt: Date.now(),
    };
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response('Bad Request', { status: 400 }));
    await expect(
      executeBatchRpc(session, 'GzXR5e', ['c_1'], { fetchImpl: mockFetch }),
    ).rejects.toThrow(GeminiRpcError);
  });
});

describe('session extraction', () => {
  it('extracts SNlM0e, FdrFJe, and cfb2h from WIZ_global_data HTML', () => {
    const html = `<script>window.WIZ_global_data = {"SNlM0e":"AJv123:999","FdrFJe":"41186426","cfb2h":"boq_gemini_20261217"};</script>`;
    const session = extractSessionFromHtml(html);
    expect(session.at).toBe('AJv123:999');
    expect(session.fSid).toBe('41186426');
    expect(session.bl).toBe('boq_gemini_20261217');
  });

  it('throws GeminiAuthError when SNlM0e is absent', () => {
    const html = `<script>window.WIZ_global_data = {"FdrFJe":"41186426"};</script>`;
    expect(() => extractSessionFromHtml(html)).toThrow(GeminiAuthError);
  });
});
