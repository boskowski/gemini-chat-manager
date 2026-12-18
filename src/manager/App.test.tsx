import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

// Enable React 19 act() in Vitest/jsdom and provide in-memory localStorage for Node 26
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

// jsdom does not implement HTMLDialogElement.showModal/close natively
beforeEach(() => {
  const storage = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (val?: string) {
    if (val !== undefined) this.returnValue = val;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

describe('Manager App UI integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.history.replaceState({}, '', '/manager.html?demo=1');
    // Ensure <meta name="color-scheme"> exists in head
    let meta = document.querySelector('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'color-scheme');
      meta.setAttribute('content', 'light dark');
      document.head.appendChild(meta);
    }
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
  });

  function setInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  it('renders demo chats, filters by search/regex, and persists selection across queries', async () => {
    await act(async () => {
      root.render(<App />);
    });

    const rows = () => container.querySelectorAll('.chat-row');
    expect(rows()).toHaveLength(5);

    // Select the first row
    const firstCheckbox = container.querySelector('.chat-row .row-checkbox-wrap') as HTMLElement;
    await act(async () => {
      firstCheckbox.click();
    });
    expect(container.textContent).toContain('1 selected');

    // Search for "365" -> matches only the unit conversion chat, yet selection count stays 1!
    const searchInput = container.querySelector('input[aria-label="Search chats"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, '365');
    });
    expect(rows()).toHaveLength(1);
    expect(container.textContent).toContain('1 selected');

    // Select this second chat too -> 2 selected across queries!
    const filteredCheckbox = container.querySelector('.chat-row .row-checkbox-wrap') as HTMLElement;
    await act(async () => {
      filteredCheckbox.click();
    });
    expect(container.textContent).toContain('2 selected');

    // Clear search and test invalid regex banner
    const regexBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '.*',
    )!;
    await act(async () => {
      regexBtn.click();
      setInputValue(searchInput, '[bad');
    });
    expect(container.querySelector('.regex-error-banner')?.textContent).toContain('Invalid regex');
  });

  it('opens split preview pane, renders markdown, and copies rich HTML for email', async () => {
    const writeSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: writeSpy, writeText: writeSpy },
    });

    await act(async () => {
      root.render(<App />);
    });

    const firstRow = container.querySelector('.chat-row') as HTMLElement;
    await act(async () => {
      firstRow.click();
    });

    expect(container.querySelector('.preview-pane')).not.toBeNull();
    expect(container.querySelector('.preview-title')?.textContent).toContain('IndexedDB');

    const copyBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.preview-toolbar button'),
    ).find((b) => b.textContent?.includes('Copy for email'))!;
    await act(async () => {
      copyBtn.click();
    });

    expect(writeSpy).toHaveBeenCalledTimes(1);
  });

  it('opens delete dialog with pinned exclusion toggle and executes deletion', async () => {
    await act(async () => {
      root.render(<App />);
    });

    // Select all 5 chats (2 pinned, 3 unpinned)
    const selectAllBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Select all (5)'),
    )!;
    await act(async () => {
      selectAllBtn.click();
    });

    const bulkDeleteBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.bulk-actions button'),
    ).find((b) => b.textContent?.includes('Delete'))!;
    await act(async () => {
      bulkDeleteBtn.click();
    });

    const deleteDialog = container.querySelector('dialog[open]') as HTMLDialogElement;
    expect(deleteDialog).not.toBeNull();
    // Pinned exclusion checkbox defaults to checked when mix of pinned & unpinned -> 3 chats targeted
    expect(deleteDialog.textContent).toContain('2 pinned chats are in this selection');
    expect(deleteDialog.textContent).toContain('Delete 3 chats?');

    // Confirm deletion of the 3 unpinned chats
    const confirmBtn = deleteDialog.querySelector('.btn-danger') as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });

    // Only the 2 pinned chats remain
    expect(container.querySelectorAll('.chat-row')).toHaveLength(2);
  });

  it('updates <meta name="color-scheme"> via SettingsDialog', async () => {
    await act(async () => {
      root.render(<App />);
    });

    const settingsBtn = container.querySelector('button[aria-label="Settings and shortcuts"]') as HTMLButtonElement;
    await act(async () => {
      settingsBtn.click();
    });

    const darkBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('dialog[open] button'),
    ).find((b) => b.textContent === 'Dark')!;
    await act(async () => {
      darkBtn.click();
    });

    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')).toBe('dark');
    expect(localStorage.getItem('color-scheme')).toBe('dark');
  });
});
