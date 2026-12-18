import type { BatchProgress, ChatRecord, ChatTurn } from '../types/chat';
import {
  executeBatchRpc,
  GeminiAuthError,
  GeminiRpcError,
  type GeminiSession,
} from './batchexecute';
import {
  computeChatStats,
  parseConversationListPage,
  parseConversationTurnsPage,
  parseGemsList,
  type ParsedConversationItem,
} from './parser';
import { clearCachedSession, getGeminiSession } from './session';

const RPC_LIST_CONVERSATIONS = 'MaZiqc';
const RPC_LIST_TURNS = 'hNvQHb';
const RPC_BATCH_DELETE = 'BU8M4c';
const RPC_SINGLE_DELETE = 'GzXR5e';
const RPC_BATCH_PIN = 'YRqng';
const RPC_LIST_GEMS = 'CNgdBe';

const BATCH_CHUNK_SIZE = 100; // Matches Gemini's native bGe chunking size

export class GeminiClient {
  private readonly fetchImpl?: typeof fetch;

  constructor(options?: { fetchImpl?: typeof fetch }) {
    this.fetchImpl = options?.fetchImpl;
  }

  async ensureSession(forceRefresh = false, signal?: AbortSignal): Promise<GeminiSession> {
    return getGeminiSession({ forceRefresh, signal, fetchImpl: this.fetchImpl });
  }

  private async callRpcWithSessionRetry(
    rpcId: string,
    payload: unknown[],
    signal?: AbortSignal,
    maxRetries?: number,
  ): Promise<unknown> {
    const session = await this.ensureSession(false, signal);
    try {
      return await executeBatchRpc(session, rpcId, payload, {
        signal,
        maxRetries,
        fetchImpl: this.fetchImpl,
      });
    } catch (err) {
      if (err instanceof GeminiAuthError) {
        // Retry once after forcing a fresh SNlM0e token fetch
        clearCachedSession();
        const refreshed = await this.ensureSession(true, signal);
        return executeBatchRpc(refreshed, rpcId, payload, {
          signal,
          maxRetries,
          fetchImpl: this.fetchImpl,
        });
      }
      throw err;
    }
  }

  async listGems(signal?: AbortSignal): Promise<Map<string, string>> {
    try {
      const data = await this.callRpcWithSessionRetry(
        RPC_LIST_GEMS,
        [2, ['en'], false],
        signal,
      );
      return parseGemsList(data);
    } catch {
      // Non-fatal: Gem names are supplementary metadata
      return new Map();
    }
  }

  async listAllConversations(options?: {
    signal?: AbortSignal;
    pageSize?: number;
    onPage?: (countSoFar: number) => void;
    /**
     * Optional callback evaluated after each unpinned page. Returning true stops
     * pagination early cleanly (used by incremental refresh without warning).
     */
    shouldStopAfterPage?: (
      pageItems: ParsedConversationItem[],
      allItemsSoFar: ParsedConversationItem[],
    ) => boolean;
  }): Promise<{
    items: ParsedConversationItem[];
    partial: boolean;
    pinnedPartial: boolean;
    stoppedEarly: boolean;
    warning?: string;
  }> {
    // Gemini caps MaZiqc at 100 items per page; using 100 halves round trips and cursor depth latency.
    const initialPageSize = options?.pageSize ?? 100;
    const all: ParsedConversationItem[] = [];
    const seen = new Set<string>();
    let partial = false;
    let pinnedPartial = false;
    let stoppedEarly = false;
    let warning: string | undefined;

    const fetchPartition = async (pinnedFlag: 0 | 1): Promise<void> => {
      let cursor: string | null = null;
      let pageSize = initialPageSize;
      let safetyPages = 0;

      while (safetyPages < 250) {
        if (options?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        safetyPages++;

        // Step down page size on transient backend errors (e.g. gRPC code 13 INTERNAL on deep pages)
        const candidateSizes = [pageSize, 20, 10].filter(
          (sz, idx, arr) => sz <= pageSize && arr.indexOf(sz) === idx,
        );

        let data: unknown;
        let lastErr: unknown = null;
        let succeeded = false;
        let hitSlowBackendDeadline = false;

        for (const trySize of candidateSizes) {
          const startedAt = Date.now();
          try {
            const payload = [trySize, cursor, [pinnedFlag, null, 1]];
            // Use 0 retries on larger page sizes so fallback to smaller pages happens immediately;
            // on the smallest size, skip retries if Gemini already hit its ~10s backend deadline.
            const isSmallest = trySize === candidateSizes[candidateSizes.length - 1];
            const retriesForSize = isSmallest && !hitSlowBackendDeadline ? 1 : 0;
            data = await this.callRpcWithSessionRetry(
              RPC_LIST_CONVERSATIONS,
              payload,
              options?.signal,
              retriesForSize,
            );
            pageSize = trySize;
            succeeded = true;
            break;
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              throw err;
            }
            if (err instanceof GeminiAuthError) {
              throw err;
            }
            lastErr = err;
            const elapsedMs = Date.now() - startedAt;
            // Gemini enforces a ~10s server-side deadline on deep MaZiqc cursors (code 13 / BardError 1096).
            if (err instanceof GeminiRpcError && err.code === 13 && elapsedMs >= 8000) {
              // At deep pagination (>= 800 items), BardError 1096 after >= 8s hits the same 10s deadline
              // even at pageSize=1; stop immediately instead of stalling another 10-20s on doomed retries.
              if (hitSlowBackendDeadline || (err.bardCode === 1096 && all.length >= 800)) {
                break;
              }
              hitSlowBackendDeadline = true;
            }
            // Only step down page size on retryable RPC errors (e.g. code 13 / 4 / 14)
            if (!(err instanceof GeminiRpcError && err.retryable)) {
              break;
            }
          }
        }

        if (!succeeded) {
          if (all.length > 0) {
            partial = true;
            const detail =
              lastErr instanceof Error ? lastErr.message : 'Gemini list pagination error';
            warning = `Loaded ${all.length} most recent chats before Gemini stopped pagination (${detail}). Older chats on Gemini are not shown yet; deleting newer chats allows older chats to load.`;
            return;
          }
          throw lastErr;
        }

        const page = parseConversationListPage(data);

        let added = 0;
        for (const item of page.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            all.push(pinnedFlag === 1 ? { ...item, pinned: true } : item);
            added++;
          }
        }

        options?.onPage?.(all.length);

        if (!page.nextPageToken || page.nextPageToken === cursor || added === 0) {
          break;
        }
        if (pinnedFlag === 0 && options?.shouldStopAfterPage?.(page.items, all)) {
          partial = true;
          stoppedEarly = true;
          break;
        }
        cursor = page.nextPageToken;
      }
    };

    // Fetch pinned conversations first (Gemini partitions pinned=1 and recent/unpinned=0),
    // then fetch all recent/unpinned conversations.
    try {
      await fetchPartition(1);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof GeminiAuthError) throw err;
      // Non-fatal if pinned partition fails; continue to recent chats
      partial = true;
      pinnedPartial = true;
      warning =
        err instanceof Error
          ? `Pinned chat fetch failed (${err.message}); loaded recent chats.`
          : 'Pinned chat fetch failed; loaded recent chats.';
    }

    await fetchPartition(0);

    return { items: all, partial, pinnedPartial, stoppedEarly, warning };
  }

  async fetchConversationTurns(
    rpcId: string,
    signal?: AbortSignal,
  ): Promise<ChatTurn[]> {
    const collected: ChatTurn[] = [];
    let cursor: string | null = null;
    let safetyPages = 0;

    while (safetyPages < 40) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      safetyPages++;

      const payload = [rpcId, 100, cursor, 1, [0], [4], null, 1];
      const data = await this.callRpcWithSessionRetry(RPC_LIST_TURNS, payload, signal);
      const page = parseConversationTurnsPage(data);

      if (page.turns.length === 0) break;
      collected.push(...page.turns);

      if (!page.nextPageToken || page.nextPageToken === cursor) {
        break;
      }
      cursor = page.nextPageToken;
    }

    // Gemini returns turns newest-first; normalize to chronological order (oldest -> newest)
    const reversed = [...collected].reverse();
    const hasAllTimestamps = reversed.every((t) => typeof t.timestamp === 'number');
    if (hasAllTimestamps && reversed.length > 1) {
      reversed.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    }
    return reversed;
  }

  async hydrateChat(chat: ChatRecord, signal?: AbortSignal): Promise<ChatRecord> {
    const turns = await this.fetchConversationTurns(chat.rpcId, signal);
    return computeChatStats({
      ...chat,
      turns,
      indexStatus: 'indexed',
      indexedAt: Date.now(),
      indexError: undefined,
    });
  }

  /**
   * Deletes chats using Gemini's native BatchDeleteConversations (BU8M4c, up to 100 per call),
   * falling back to concurrent single DeleteConversation (GzXR5e) calls if a batch fails.
   * No artificial throttling; adaptive backoff occurs only on HTTP 429/5xx in executeBatchRpc.
   */
  async deleteConversations(
    chats: Array<{ id: string; rpcId: string; title: string }>,
    options?: {
      signal?: AbortSignal;
      onProgress?: (progress: BatchProgress) => void;
      onDeletedIds?: (ids: string[]) => Promise<void> | void;
    },
  ): Promise<BatchProgress> {
    const progress: BatchProgress = {
      total: chats.length,
      completed: 0,
      succeeded: 0,
      failed: [],
      cancelled: false,
    };

    const emit = () => options?.onProgress?.({ ...progress, failed: [...progress.failed] });
    emit();

    for (let i = 0; i < chats.length; i += BATCH_CHUNK_SIZE) {
      if (options?.signal?.aborted) {
        progress.cancelled = true;
        emit();
        return progress;
      }

      const chunk = chats.slice(i, i + BATCH_CHUNK_SIZE);
      const rpcIds = chunk.map((c) => c.rpcId);

      try {
        await this.callRpcWithSessionRetry(RPC_BATCH_DELETE, [rpcIds], options?.signal);
        progress.completed += chunk.length;
        progress.succeeded += chunk.length;
        await options?.onDeletedIds?.(chunk.map((c) => c.id));
        emit();
      } catch (batchErr) {
        if (batchErr instanceof DOMException && batchErr.name === 'AbortError') {
          progress.cancelled = true;
          emit();
          return progress;
        }
        if (batchErr instanceof GeminiAuthError) {
          throw batchErr;
        }

        // Fallback: delete items in this chunk concurrently (worker pool of 6) via GzXR5e
        await this.deleteChunkIndividually(chunk, progress, emit, options);
        if (progress.cancelled) return progress;
      }
    }

    return progress;
  }

  private async deleteChunkIndividually(
    chunk: Array<{ id: string; rpcId: string; title: string }>,
    progress: BatchProgress,
    emit: () => void,
    options?: {
      signal?: AbortSignal;
      onDeletedIds?: (ids: string[]) => Promise<void> | void;
    },
  ): Promise<void> {
    const CONCURRENCY = 6;
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < chunk.length) {
        if (options?.signal?.aborted) {
          progress.cancelled = true;
          emit();
          return;
        }
        const item = chunk[cursor++];
        try {
          await this.callRpcWithSessionRetry(
            RPC_SINGLE_DELETE,
            [item.rpcId],
            options?.signal,
          );
          progress.completed++;
          progress.succeeded++;
          await options?.onDeletedIds?.([item.id]);
          emit();
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            progress.cancelled = true;
            emit();
            return;
          }
          progress.completed++;
          progress.failed.push({
            id: item.id,
            title: item.title,
            error: err instanceof Error ? err.message : 'Delete failed',
          });
          emit();
        }
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, chunk.length) }, () => worker());
    await Promise.all(workers);
  }

  /**
   * Pins or unpins chats via Gemini's native BatchPinConversations (YRqng, chunks of 100).
   */
  async setPinned(
    chats: Array<{ id: string; rpcId: string; title: string }>,
    pinned: boolean,
    signal?: AbortSignal,
  ): Promise<BatchProgress> {
    const progress: BatchProgress = {
      total: chats.length,
      completed: 0,
      succeeded: 0,
      failed: [],
      cancelled: false,
    };

    for (let i = 0; i < chats.length; i += BATCH_CHUNK_SIZE) {
      if (signal?.aborted) {
        progress.cancelled = true;
        return progress;
      }
      const chunk = chats.slice(i, i + BATCH_CHUNK_SIZE);
      const rpcIds = chunk.map((c) => c.rpcId);

      try {
        await this.callRpcWithSessionRetry(RPC_BATCH_PIN, [rpcIds, pinned], signal);
        progress.completed += chunk.length;
        progress.succeeded += chunk.length;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          progress.cancelled = true;
          return progress;
        }
        if (err instanceof GeminiAuthError) throw err;

        for (const item of chunk) {
          progress.completed++;
          progress.failed.push({
            id: item.id,
            title: item.title,
            error: err instanceof Error ? err.message : 'Pin update failed',
          });
        }
      }
    }

    return progress;
  }
}
