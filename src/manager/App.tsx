import { ExternalLink } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { ChatStore } from '../db/store';
import { copyChatAsRichHtml } from '../export/clipboard';
import type { ExportOutcome } from '../export/exporter';
import { GeminiAuthError, GeminiRpcError } from '../gemini/batchexecute';
import { GeminiClient } from '../gemini/client';
import { filterAndSortChats } from '../search/filterEngine';
import { SyncEngine } from '../sync/syncEngine';
import {
  DEFAULT_FILTER_STATE,
  type BatchProgress,
  type ChatRecord,
  type FilterState,
  type SyncStatus,
} from '../types/chat';
import { createDemoChats, isDemoMode } from '../utils/demoData';
import {
  applyThemePreference,
  getStoredTheme,
  subscribeThemeStorageSync,
  type ThemePreference,
} from '../utils/theme';
import { BulkActionBar } from './components/BulkActionBar';
import { ChatList } from './components/ChatList';
import { DeleteDialog } from './components/DeleteDialog';
import { ExportDialog } from './components/ExportDialog';
import { FilterBar } from './components/FilterBar';
import { HeaderBar } from './components/HeaderBar';
import { PreviewPane } from './components/PreviewPane';
import { SettingsDialog } from './components/SettingsDialog';

interface ToastItem {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export function App() {
  const demo = useMemo(() => isDemoMode(), []);

  const clientRef = useRef<GeminiClient | null>(null);
  const storeRef = useRef<ChatStore | null>(null);
  const syncRef = useRef<SyncEngine | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastCheckedIndexRef = useRef<number | null>(null);
  const toastIdRef = useRef(1);

  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [filter, setFilter] = useState<FilterState>(DEFAULT_FILTER_STATE);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [busyPin, setBusyPin] = useState(false);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    phase: 'idle',
    totalChats: 0,
    indexedChats: 0,
    failedChats: 0,
  });

  const [exportTargets, setExportTargets] = useState<ChatRecord[] | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<ChatRecord[] | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dismissedWarning, setDismissedWarning] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(() => getStoredTheme());
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((text: string, kind: ToastItem['kind'] = 'info') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // Theme cross-tab sync
  useEffect(() => {
    return subscribeThemeStorageSync((next) => setTheme(next));
  }, []);

  const handleChangeTheme = useCallback((pref: ThemePreference) => {
    setTheme(pref);
    applyThemePreference(pref);
  }, []);

  // Initialize store, client, and two-stage sync engine
  useEffect(() => {
    if (demo) {
      const demoChats = createDemoChats();
      setChats(demoChats);
      setSyncStatus({
        phase: 'idle',
        totalChats: demoChats.length,
        indexedChats: demoChats.length,
        failedChats: 0,
        lastListSyncAt: Date.now(),
        message: 'Demo dataset loaded',
      });
      return;
    }

    const client = new GeminiClient();
    const store = new ChatStore();
    const engine = new SyncEngine(client, store, {
      onStatus: (status) => setSyncStatus(status),
      onChatsUpdated: (list) => setChats(list),
      onChatHydrated: (hydrated) => {
        setChats((prev) => {
          const idx = prev.findIndex((c) => c.id === hydrated.id);
          if (idx === -1) return prev;
          const next = [...prev];
          next[idx] = hydrated;
          return next;
        });
      },
      onChatRemoved: (chatId) => {
        setChats((prev) => prev.filter((c) => c.id !== chatId));
        setSelectedIds((prev) => {
          if (!prev.has(chatId)) return prev;
          const next = new Set(prev);
          next.delete(chatId);
          return next;
        });
        setActiveChatId((curr) => (curr === chatId ? null : curr));
      },
    });

    clientRef.current = client;
    storeRef.current = store;
    syncRef.current = engine;

    let cancelled = false;
    void (async () => {
      try {
        await engine.loadCached();
        if (!cancelled) {
          await engine.startSync();
        }
      } catch (err) {
        if (!cancelled) {
          setSyncStatus((prev) => ({
            ...prev,
            phase: 'error',
            error: err instanceof Error ? err.message : 'Initialization failed',
          }));
        }
      }
    })();

    const handleBeforeUnload = () => {
      engine.stop();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      engine.stop();
      void store.close();
    };
  }, [demo]);

  // Derived Gem options for filter dropdown
  const gemOptions = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const c of chats) {
      if (!c.gem) continue;
      const existing = counts.get(c.gem.id);
      if (existing) {
        existing.count++;
        if (c.gem.name && existing.name === c.gem.id) existing.name = c.gem.name;
      } else {
        counts.set(c.gem.id, {
          id: c.gem.id,
          name: c.gem.name ?? c.gem.id,
          count: 1,
        });
      }
    }
    return Array.from(counts.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [chats]);

  // Filtered & sorted chat items
  const filterResult = useMemo(
    () => filterAndSortChats(chats, filter, selectedIds),
    [chats, filter, selectedIds],
  );

  const visibleItems = filterResult.items;

  // Keep selectedIds pruned to existing chats
  const chatsById = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);

  const selectedChats = useMemo(() => {
    const list: ChatRecord[] = [];
    for (const id of selectedIds) {
      const chat = chatsById.get(id);
      if (chat) list.push(chat);
    }
    return list;
  }, [selectedIds, chatsById]);

  const selectedVisibleCount = useMemo(
    () => visibleItems.reduce((acc, item) => acc + (selectedIds.has(item.chat.id) ? 1 : 0), 0),
    [visibleItems, selectedIds],
  );

  const allSelectedPinned =
    selectedChats.length > 0 && selectedChats.every((c) => c.pinned);

  const activeChat = useMemo(
    () => (activeChatId ? chatsById.get(activeChatId) ?? null : null),
    [activeChatId, chatsById],
  );

  const handleChangeFilter = useCallback((patch: Partial<FilterState>) => {
    setFilter((prev) => ({ ...prev, ...patch }));
    lastCheckedIndexRef.current = null;
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilter((prev) => ({
      ...DEFAULT_FILTER_STATE,
      sortField: prev.sortField,
      sortDirection: prev.sortDirection,
    }));
    lastCheckedIndexRef.current = null;
  }, []);

  // Ensure a chat is hydrated on demand (for preview, copy, or export)
  const ensureHydrated = useCallback(
    async (chat: ChatRecord, signal?: AbortSignal): Promise<ChatRecord> => {
      if (demo || (chat.indexStatus === 'indexed' && chat.turns.length > 0)) {
        return chat;
      }
      if (!syncRef.current) return chat;
      return syncRef.current.ensureHydrated(chat, signal);
    },
    [demo],
  );

  // Hydrate active preview chat if it hasn't been indexed yet
  const openPreview = useCallback(
    (chat: ChatRecord, index?: number) => {
      setActiveChatId(chat.id);
      if (index !== undefined) setFocusedIndex(index);

      if (!demo && chat.indexStatus !== 'indexed') {
        setLoadingPreviewId(chat.id);
        void ensureHydrated(chat)
          .catch((err) => {
            if (err instanceof GeminiAuthError) {
              setSyncStatus((prev) => ({
                ...prev,
                phase: 'signed_out',
                message: err.message,
                error: err.message,
              }));
            } else if (err instanceof GeminiRpcError && err.code === 5) {
              pushToast(
                'Chat no longer exists on Gemini and was removed from local cache.',
                'info',
              );
            } else {
              pushToast(
                err instanceof Error ? err.message : 'Failed to load chat content',
                'error',
              );
            }
          })
          .finally(() => {
            setLoadingPreviewId((curr) => (curr === chat.id ? null : curr));
          });
      }
    },
    [demo, ensureHydrated, pushToast],
  );

  // Selection handlers (persistent across filters)
  const handleCheckboxClick = useCallback(
    (chatId: string, index: number, shiftKey: boolean, event: MouseEvent) => {
      event.stopPropagation();

      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (shiftKey && lastCheckedIndexRef.current !== null) {
          const start = Math.min(lastCheckedIndexRef.current, index);
          const end = Math.max(lastCheckedIndexRef.current, index);
          const targetState = !prev.has(chatId);
          for (let i = start; i <= end; i++) {
            const id = visibleItems[i]?.chat.id;
            if (!id) continue;
            if (targetState) next.add(id);
            else next.delete(id);
          }
        } else {
          if (next.has(chatId)) next.delete(chatId);
          else next.add(chatId);
        }
        return next;
      });
      lastCheckedIndexRef.current = index;
    },
    [visibleItems],
  );

  const handleToggleSelectVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allVisSelected =
        visibleItems.length > 0 && visibleItems.every((it) => next.has(it.chat.id));
      for (const it of visibleItems) {
        if (allVisSelected) next.delete(it.chat.id);
        else next.add(it.chat.id);
      }
      return next;
    });
  }, [visibleItems]);

  const handleSelectAllMatching = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const it of visibleItems) {
        next.add(it.chat.id);
      }
      return next;
    });
  }, [visibleItems]);

  const handleInvertVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const it of visibleItems) {
        if (next.has(it.chat.id)) next.delete(it.chat.id);
        else next.add(it.chat.id);
      }
      return next;
    });
  }, [visibleItems]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setFilter((prev) => (prev.selectedOnly ? { ...prev, selectedOnly: false } : prev));
    lastCheckedIndexRef.current = null;
  }, []);

  // Pin / Unpin (single & bulk)
  const executePin = useCallback(
    async (targets: ChatRecord[], pinned: boolean) => {
      if (targets.length === 0) return;
      setBusyPin(true);
      try {
        if (!demo && clientRef.current) {
          const result = await clientRef.current.setPinned(targets, pinned);
          if (result.failed.length > 0) {
            pushToast(
              `Failed to ${pinned ? 'pin' : 'unpin'} ${result.failed.length} chat(s)`,
              'error',
            );
            return;
          }
        }

        const ids = targets.map((t) => t.id);
        if (!demo && storeRef.current) {
          await storeRef.current.updatePinned(ids, pinned);
        }

        const idSet = new Set(ids);
        setChats((prev) => {
          const next = prev.map((c) => (idSet.has(c.id) ? { ...c, pinned } : c));
          syncRef.current?.syncExternalUpdate(next);
          return next;
        });

        pushToast(
          `${pinned ? 'Pinned' : 'Unpinned'} ${targets.length} ${targets.length === 1 ? 'chat' : 'chats'}`,
          'success',
        );
      } catch (err) {
        if (err instanceof GeminiAuthError) {
          setSyncStatus((prev) => ({
            ...prev,
            phase: 'signed_out',
            message: err.message,
            error: err.message,
          }));
        } else {
          pushToast(err instanceof Error ? err.message : 'Pin update failed', 'error');
        }
      } finally {
        setBusyPin(false);
      }
    },
    [demo, pushToast],
  );

  // Rich HTML clipboard copy (Gmail-ready)
  const handleCopyEmail = useCallback(
    async (chat: ChatRecord): Promise<boolean> => {
      try {
        const hydrated = await ensureHydrated(chat);
        await copyChatAsRichHtml(hydrated, { includeThinking: false });
        pushToast('Copied formatted chat to clipboard (ready for Gmail)', 'success');
        return true;
      } catch (err) {
        pushToast(
          err instanceof Error ? err.message : 'Failed to copy chat to clipboard',
          'error',
        );
        return false;
      }
    },
    [ensureHydrated, pushToast],
  );

  // Deletion runner passed into DeleteDialog
  const handleExecuteDelete = useCallback(
    async (
      targets: ChatRecord[],
      options: { signal: AbortSignal; onProgress: (p: BatchProgress) => void },
    ): Promise<BatchProgress> => {
      const prevStatus = syncRef.current?.getStatus();
      const wasRunning = syncRef.current?.isRunning() ?? false;
      const wasListing =
        wasRunning &&
        (prevStatus?.phase === 'authenticating' || prevStatus?.phase === 'listing');
      const wasTruncated = prevStatus?.listTruncated === true;
      let deletedAny = false;
      let markedPendingFullSync = false;
      let authFailed = false;

      const removeDeletedLocally = async (deletedIds: string[]) => {
        if (deletedIds.length === 0) return;
        deletedAny = true;
        syncRef.current?.markDeleted(deletedIds);
        if (!demo && wasTruncated && !markedPendingFullSync) {
          markedPendingFullSync = true;
          await syncRef.current?.markPendingFullListSync();
        }
        if (!demo && storeRef.current) {
          await storeRef.current.deleteChats(deletedIds);
        }
        const delSet = new Set(deletedIds);
        setChats((prev) => {
          const next = prev.filter((c) => !delSet.has(c.id));
          syncRef.current?.syncExternalUpdate(next);
          return next;
        });
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of deletedIds) next.delete(id);
          return next;
        });
        setActiveChatId((curr) => (curr && delSet.has(curr) ? null : curr));
      };

      if (demo) {
        const progress: BatchProgress = {
          total: targets.length,
          completed: targets.length,
          succeeded: targets.length,
          failed: [],
          cancelled: false,
        };
        await removeDeletedLocally(targets.map((t) => t.id));
        options.onProgress(progress);
        return progress;
      }

      if (!clientRef.current) {
        throw new Error('Gemini client not initialized');
      }

      // Pause background sync/indexing during deletion so in-flight hydrations cannot race
      if (wasRunning) {
        syncRef.current?.pause();
      }

      try {
        return await clientRef.current.deleteConversations(targets, {
          signal: options.signal,
          onProgress: options.onProgress,
          onDeletedIds: removeDeletedLocally,
        });
      } catch (err) {
        if (err instanceof GeminiAuthError) {
          authFailed = true;
        }
        throw err;
      } finally {
        if (!authFailed && ((wasTruncated && deletedAny) || wasListing)) {
          // Deleting chats shifts older unloaded conversations above Gemini's deep-cursor cutoff
          void syncRef.current?.startSync({ fullSync: true });
        } else if (!authFailed && wasRunning && syncRef.current?.isPaused()) {
          void syncRef.current.resume();
        }
      }
    },
    [demo],
  );

  const handleDeleteComplete = useCallback(
    (result: BatchProgress) => {
      if (result.succeeded > 0) {
        pushToast(
          `Deleted ${result.succeeded} ${result.succeeded === 1 ? 'chat' : 'chats'}`,
          result.failed.length > 0 ? 'info' : 'success',
        );
      }
    },
    [pushToast],
  );

  const handleExportSuccess = useCallback(
    (outcome: ExportOutcome) => {
      const imgNote =
        outcome.downloadedImages > 0
          ? ` (${outcome.downloadedImages} images included)`
          : '';
      pushToast(
        `Exported ${outcome.exportedCount} ${outcome.exportedCount === 1 ? 'chat' : 'chats'} to ${outcome.outputLabel}${imgNote}`,
        'success',
      );
    },
    [pushToast],
  );

  const handleRefresh = useCallback(
    (fullSync = false) => {
      if (demo) {
        pushToast('Demo mode active (using local fixture dataset)', 'info');
        return;
      }
      if (fullSync) {
        setDismissedWarning(null);
      }
      void syncRef.current?.startSync({ fullSync });
    },
    [demo, pushToast],
  );

  const handleRebuildIndex = useCallback(() => {
    if (demo) return;
    void syncRef.current?.startSync({ forceFullReindex: true });
    pushToast('Re-indexing all chat bodies…', 'info');
  }, [demo, pushToast]);

  const handleClearCache = useCallback(() => {
    if (demo) {
      setChats([]);
      setSelectedIds(new Set());
      setActiveChatId(null);
      return;
    }
    syncRef.current?.stop();
    void (async () => {
      await storeRef.current?.clearAll();
      setChats([]);
      setSelectedIds(new Set());
      setActiveChatId(null);
      setSyncStatus({
        phase: 'idle',
        totalChats: 0,
        indexedChats: 0,
        failedChats: 0,
        message: 'Local cache cleared',
      });
      pushToast('Local cache cleared', 'info');
    })();
  }, [demo, pushToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;

      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '/' && !inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === 'Escape') {
        if (inInput) {
          (target as HTMLElement).blur();
        } else if (activeChatId) {
          setActiveChatId(null);
        }
        return;
      }

      if (inInput || e.ctrlKey || e.metaKey || e.altKey) return;
      if (visibleItems.length === 0) return;

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(visibleItems.length - 1, prev + 1));
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev <= 0 ? 0 : prev - 1));
      } else if (e.key === 'x' && focusedIndex >= 0 && focusedIndex < visibleItems.length) {
        e.preventDefault();
        const id = visibleItems[focusedIndex].chat.id;
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < visibleItems.length) {
        e.preventDefault();
        const chat = visibleItems[focusedIndex].chat;
        if (activeChatId === chat.id) {
          setActiveChatId(null);
        } else {
          openPreview(chat, focusedIndex);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeChatId, focusedIndex, openPreview, visibleItems]);

  return (
    <div className="app-shell">
      <HeaderBar
        filter={filter}
        regexError={filterResult.parsedQuery.regexError}
        syncStatus={syncStatus}
        searchInputRef={searchInputRef}
        onChangeFilter={handleChangeFilter}
        onRefresh={handleRefresh}
        onPauseSync={() => syncRef.current?.pause()}
        onResumeSync={() => void syncRef.current?.resume()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <FilterBar
        filter={filter}
        gems={gemOptions}
        selectedCount={selectedChats.length}
        onChangeFilter={handleChangeFilter}
        onResetFilters={handleResetFilters}
      />

      {filterResult.parsedQuery.regexError && (
        <div className="regex-error-banner" role="alert">
          <span>Invalid regex: {filterResult.parsedQuery.regexError}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => handleChangeFilter({ regexMode: false })}
          >
            Disable regex mode
          </button>
        </div>
      )}

      {syncStatus.warning && dismissedWarning !== syncStatus.warning && (
        <div className="status-banner signed-out" role="status">
          <span>{syncStatus.warning}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={() => handleRefresh(true)}>
              Retry
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setDismissedWarning(syncStatus.warning ?? null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {syncStatus.phase === 'signed_out' && (
        <div className="status-banner signed-out" role="alert">
          <span>
            {syncStatus.message ??
              'Sign in to https://gemini.google.com/app in this browser profile to sync your chats.'}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <a
              href="https://gemini.google.com/app"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={13} />
              Open Gemini
            </a>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => handleRefresh(false)}>
              Retry sync
            </button>
          </div>
        </div>
      )}

      <main className="workspace">
        <div className={`list-column ${activeChat ? '' : 'full-width'}`}>
          <BulkActionBar
            visibleCount={visibleItems.length}
            totalCount={chats.length}
            selectedCount={selectedChats.length}
            selectedVisibleCount={selectedVisibleCount}
            allSelectedPinned={allSelectedPinned}
            busyPin={busyPin}
            onToggleSelectVisible={handleToggleSelectVisible}
            onSelectAllMatching={handleSelectAllMatching}
            onInvertVisible={handleInvertVisible}
            onClearSelection={handleClearSelection}
            onBulkPin={(pinned) => void executePin(selectedChats, pinned)}
            onBulkExport={() => setExportTargets(selectedChats)}
            onBulkDelete={() => setDeleteTargets(selectedChats)}
          />

          <ChatList
            items={visibleItems}
            highlightRegex={filterResult.highlightRegex}
            selectedIds={selectedIds}
            activeChatId={activeChatId}
            focusedIndex={focusedIndex}
            totalChats={chats.length}
            onRowClick={(chat, idx) => openPreview(chat, idx)}
            onCheckboxClick={handleCheckboxClick}
            onTogglePin={(chat) => void executePin([chat], !chat.pinned)}
            onCopyEmail={(chat) => void handleCopyEmail(chat)}
            onResetFilters={handleResetFilters}
          />
        </div>

        {activeChat && (
          <PreviewPane
            chat={activeChat}
            highlightRegex={filterResult.highlightRegex}
            loadingBody={loadingPreviewId === activeChat.id}
            onClose={() => setActiveChatId(null)}
            onTogglePin={(chat) => void executePin([chat], !chat.pinned)}
            onCopyEmail={handleCopyEmail}
            onExportSingle={(chat) => setExportTargets([chat])}
            onDeleteSingle={(chat) => setDeleteTargets([chat])}
            onRetryHydrate={(chat) => openPreview(chat)}
          />
        )}
      </main>

      <ExportDialog
        open={exportTargets !== null}
        chats={exportTargets ?? []}
        ensureHydrated={ensureHydrated}
        onClose={() => setExportTargets(null)}
        onSuccess={handleExportSuccess}
      />

      <DeleteDialog
        open={deleteTargets !== null}
        chats={deleteTargets ?? []}
        listTruncated={syncStatus.listTruncated}
        ensureHydrated={ensureHydrated}
        onExecuteDelete={handleExecuteDelete}
        onClose={() => setDeleteTargets(null)}
        onComplete={handleDeleteComplete}
      />

      <SettingsDialog
        open={settingsOpen}
        theme={theme}
        syncStatus={syncStatus}
        onChangeTheme={handleChangeTheme}
        onFullSync={() => handleRefresh(true)}
        onRebuildIndex={handleRebuildIndex}
        onClearCache={handleClearCache}
        onClose={() => setSettingsOpen(false)}
      />

      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
