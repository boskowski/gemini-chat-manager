import { describe, expect, it, vi } from 'vitest';
import { GeminiClient } from './client';
import { clearCachedSession } from './session';

function makeBatchResp(rpcId: string, data: unknown): Response {
  const inner = data === null ? null : JSON.stringify(data);
  const env = JSON.stringify([['wrb.fr', rpcId, inner, null, null, null, 'generic']]);
  return new Response(`)]}'\n\n${env.length}\n${env}\n`, { status: 200 });
}

function makeAppHtmlResponse(): Response {
  return new Response(
    `<script>window.WIZ_global_data={"SNlM0e":"tok_abc","FdrFJe":"999","cfb2h":"boq_test"};</script>`,
    { status: 200 },
  );
}

describe('GeminiClient', () => {
  it('paginates MaZiqc across pinned and unpinned partitions', async () => {
    clearCachedSession();
    let unpinnedCall = 0;

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/app')) return makeAppHtmlResponse();
      if (url.includes('rpcids=MaZiqc')) {
        const params = new URLSearchParams(String(init?.body ?? ''));
        const inner = JSON.parse(JSON.parse(params.get('f.req')!)[0][0][1]);
        const pinnedFlag = inner[2][0];
        if (pinnedFlag === 1) {
          return makeBatchResp('MaZiqc', [
            null,
            null,
            [['c_pin1', 'Pinned Chat', true, false, null, [1761000000, 0]]],
          ]);
        }
        unpinnedCall++;
        if (unpinnedCall === 1) {
          return makeBatchResp('MaZiqc', [
            null,
            'page_2',
            [['c_001', 'First Chat', false, false, null, [1760000000, 0]]],
          ]);
        }
        return makeBatchResp('MaZiqc', [
          null,
          null,
          [['c_002', 'Second Chat', false, false, null, [1759000000, 0]]],
        ]);
      }
      return new Response('not found', { status: 404 });
    });

    const client = new GeminiClient({ fetchImpl: mockFetch });
    const res = await client.listAllConversations();
    expect(res.partial).toBe(false);
    expect(res.stoppedEarly).toBe(false);
    expect(res.items).toHaveLength(3);
    expect(res.items[0]).toMatchObject({ id: 'pin1', pinned: true });
    expect(res.items[1].id).toBe('001');
    expect(res.items[2].id).toBe('002');
  });

  it('stops pagination cleanly when shouldStopAfterPage returns true', async () => {
    clearCachedSession();
    let unpinnedCalls = 0;

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/app')) return makeAppHtmlResponse();
      if (url.includes('rpcids=MaZiqc')) {
        const params = new URLSearchParams(String(init?.body ?? ''));
        const inner = JSON.parse(JSON.parse(params.get('f.req')!)[0][0][1]);
        const pinnedFlag = inner[2][0];
        if (pinnedFlag === 1) return makeBatchResp('MaZiqc', [null, null, []]);
        unpinnedCalls++;
        return makeBatchResp('MaZiqc', [
          null,
          `page_${unpinnedCalls + 1}`,
          [['c_001', 'First Chat', false, false, null, [1760000000, 0]]],
        ]);
      }
      return new Response('not found', { status: 404 });
    });

    const client = new GeminiClient({ fetchImpl: mockFetch });
    const res = await client.listAllConversations({
      shouldStopAfterPage: () => true,
    });
    expect(unpinnedCalls).toBe(1);
    expect(res.partial).toBe(true);
    expect(res.stoppedEarly).toBe(true);
    expect(res.warning).toBeUndefined();
  });

  it('recovers from gRPC code 13 by stepping down page size, and preserves partial results if persistent', async () => {
    clearCachedSession();

    const makeError13 = () => {
      const env = JSON.stringify([['wrb.fr', 'MaZiqc', null, null, null, [13]]]);
      return new Response(`)]}'\n\n${env.length}\n${env}\n`, { status: 200 });
    };

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/app')) return makeAppHtmlResponse();
      if (url.includes('rpcids=MaZiqc')) {
        const params = new URLSearchParams(String(init?.body ?? ''));
        const inner = JSON.parse(JSON.parse(params.get('f.req')!)[0][0][1]);
        const pageSize = inner[0];
        const cursor = inner[1];
        const pinnedFlag = inner[2][0];
        if (pinnedFlag === 1) return makeBatchResp('MaZiqc', [null, null, []]);
        if (cursor === null) {
          return makeBatchResp('MaZiqc', [
            null,
            'cursor_step',
            [['c_001', 'Page 1 Chat', false, false, null, [1760000000, 0]]],
          ]);
        }
        if (cursor === 'cursor_step') {
          // Fail on pageSize=50 with code 13, succeed when client steps down to 20
          if (pageSize > 20) return makeError13();
          return makeBatchResp('MaZiqc', [
            null,
            'cursor_broken',
            [['c_002', 'Page 2 Chat', false, false, null, [1759000000, 0]]],
          ]);
        }
        // Always return code 13 on cursor_broken -> should preserve c_001 and c_002!
        return makeError13();
      }
      return new Response('not found', { status: 404 });
    });

    const client = new GeminiClient({ fetchImpl: mockFetch });
    const res = await client.listAllConversations();
    expect(res.partial).toBe(true);
    expect(res.warning).toContain('error code 13');
    expect(res.items.map((i) => i.id)).toEqual(['001', '002']);
  }, 30000);

  it('uses BU8M4c batch delete and falls back to GzXR5e when batch fails', async () => {
    clearCachedSession();
    const deletedIds: string[] = [];

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/app')) return makeAppHtmlResponse();
      if (url.includes('rpcids=BU8M4c')) {
        return new Response('Bad Request', { status: 400 });
      }
      if (url.includes('rpcids=GzXR5e')) {
        return makeBatchResp('GzXR5e', null);
      }
      return new Response('not found', { status: 404 });
    });

    const client = new GeminiClient({ fetchImpl: mockFetch });
    const res = await client.deleteConversations(
      [
        { id: '001', rpcId: 'c_001', title: 'One' },
        { id: '002', rpcId: 'c_002', title: 'Two' },
      ],
      {
        onDeletedIds: (ids) => {
          deletedIds.push(...ids);
        },
      },
    );

    expect(res.succeeded).toBe(2);
    expect(res.failed).toHaveLength(0);
    expect(deletedIds.sort()).toEqual(['001', '002']);
  });

  it('calls YRqng for batch pin/unpin', async () => {
    clearCachedSession();
    let capturedBody = '';

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/app')) return makeAppHtmlResponse();
      if (url.includes('rpcids=YRqng')) {
        capturedBody = String(init?.body ?? '');
        return makeBatchResp('YRqng', null);
      }
      return new Response('not found', { status: 404 });
    });

    const client = new GeminiClient({ fetchImpl: mockFetch });
    const res = await client.setPinned(
      [{ id: '001', rpcId: 'c_001', title: 'One' }],
      true,
    );
    expect(res.succeeded).toBe(1);
    const params = new URLSearchParams(capturedBody);
    const outer = JSON.parse(params.get('f.req')!);
    expect(outer[0][0][0]).toBe('YRqng');
    expect(JSON.parse(outer[0][0][1])).toEqual([['c_001'], true]);
  });
});
