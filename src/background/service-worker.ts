const MANAGER_PAGE = 'manager.html';

async function findExistingManagerTab(
  managerUrl: string,
): Promise<{ tabId: number; windowId?: number } | null> {
  if (typeof chrome.runtime.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['TAB' as chrome.runtime.ContextType],
    });
    const match = contexts.find(
      (ctx) =>
        typeof ctx.tabId === 'number' &&
        ctx.tabId >= 0 &&
        typeof ctx.documentUrl === 'string' &&
        ctx.documentUrl.startsWith(managerUrl),
    );
    if (match && typeof match.tabId === 'number') {
      return {
        tabId: match.tabId,
        windowId:
          typeof match.windowId === 'number' && match.windowId >= 0 ? match.windowId : undefined,
      };
    }
  }

  const existingTabs = await chrome.tabs.query({ url: `${managerUrl}*` });
  const existing = existingTabs[0];
  if (existing?.id !== undefined) {
    return { tabId: existing.id, windowId: existing.windowId };
  }

  return null;
}

async function openOrFocusManager(): Promise<void> {
  const managerUrl = chrome.runtime.getURL(MANAGER_PAGE);
  const existing = await findExistingManagerTab(managerUrl);

  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true });
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    return;
  }

  await chrome.tabs.create({ url: managerUrl });
}

chrome.action.onClicked.addListener(() => {
  void openOrFocusManager().catch((err) => {
    console.error('Failed to open Chat Manager for Gemini:', err);
  });
});
