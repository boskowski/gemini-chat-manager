# AGENTS.md — Rules and Facts for Coding Agents

## Project
- **Scope:** Chrome and Microsoft Edge Manifest V3 browser extension (`Chat Manager for Gemini`) to browse, search, filter, preview, pin, copy for Gmail, export, and permanently delete chats from `https://gemini.google.com/app`. Unofficial open-source project (MIT).
- **Target environment:** Google Chrome and Microsoft Edge (published on Chrome Web Store & Microsoft Edge Add-ons, or loaded unpacked from `dist/`). Do not modify `~/.config/` browser flag files unless explicitly requested.
- **Account model:** Single default Google account (`https://gemini.google.com/app`) per browser profile. Zero DOM modifications on `gemini.google.com` (no `content_scripts`).
- **Branch:** `main`.

## Commands
- `npm install` — install dependencies.
- `npm test` — run Vitest unit and React DOM integration tests (`src/**/*.test.ts(x)`).
- `npm run build` — run `tsc --noEmit && vite build` into `dist/`.
- `npm run pack` — build `dist/` and package a clean store ZIP into `release/`.
- `npm run icons` — regenerate `public/icons/icon-{16,48,128}.png` and `store-assets/edge-logo-300.png` via [scripts/generate-icons.mjs](scripts/generate-icons.mjs).
- `npm run store-assets` — regenerate icons, build, and capture `store-assets/` RGB24 screenshots and promo tile from `?demo=1`.
- Demo mode (offline UI verification without touching real Gemini data): `npx vite preview --host 127.0.0.1 --port 4173` and open `http://127.0.0.1:4173/manager.html?demo=1`.

## Layout
- `public/manifest.json` — MV3 manifest (`action` without `default_popup`, `Alt+Shift+G` command, zero API `permissions`, scoped `host_permissions` only for `gemini.google.com`, `*.googleusercontent.com`, `*.ggpht.com`).
- `public/theme-init.js` — tiny synchronous script loaded in `manager.html` `<head>` to prevent color-scheme FOUC under MV3 CSP (no inline `<script>`).
- `public/icons/` — generated RGBA PNGs (`icon-16.png`, `icon-48.png`, `icon-128.png`). Every referenced manifest icon must exist at exact pixel dimensions.
- `store-assets/` — store submission assets (`edge-logo-300.png`, `promo-440x280.png`, `screenshot-*.png`); never included in `dist/` or packaged ZIPs.
- `CHROMEWEBSTORE.md` / `PRIVACY.md` / `LICENSE` — store listing source of truth, privacy policy, and MIT license.
- `manager.html` — dedicated full-tab manager entry page.
- `src/background/service-worker.ts` — stateless MV3 service worker; opens or focuses `manager.html` on toolbar icon click or command.
- `src/types/chat.ts` — canonical types (`ChatRecord`, `ChatTurn`, `FilterState`, `ExportOptions`, `SyncStatus`, `BatchProgress`).
- `src/gemini/` — Gemini web protocol layer:
  - `session.ts` — fetches `https://gemini.google.com/app` (`credentials: 'include'`) and extracts `SNlM0e` (`at`), `FdrFJe` (`f.sid`), and `cfb2h` (`bl`) from `WIZ_global_data`.
  - `batchexecute.ts` — double-JSON `f.req` encoder, anti-XSSI (`)]}'`) length-prefixed stream parser, adaptive backoff on HTTP `429`/`5xx` and transient gRPC codes (`4`, `8`, `13`, `14`).
  - `parser.ts` — defensive protobuf-JSON parsers for conversation lists, turns, Gems, timestamps, thinking traces (candidate index `37`), images, and citations.
  - `client.ts` — high-level RPC operations (`listAllConversations`, `fetchConversationTurns`, `hydrateChat`, `listGems`, `deleteConversations`, `setPinned`).
- `src/db/store.ts` — IndexedDB (`gemini-chat-manager-db` v1) persistence and list reconciliation.
- `src/sync/syncEngine.ts` — two-stage sync (runs only while manager tab is open; stops on `beforeunload`).
- `src/search/` — `queryParser.ts` (phrases `"..."`, `-exclude`, regex mode) and `filterEngine.ts` (date range, pinned, length, code/images/gem facets, `selectedOnly`, snippets, sorting).
- `src/export/` — `filename.ts`, `markdown.ts` (YAML frontmatter), `json.ts`, `html.ts` (standalone archival HTML + Gmail inline-styled fragment), `clipboard.ts` (`ClipboardItem` `text/html` + `text/plain`), `exporter.ts` (single file, ZIP via `fflate`, File System Access API `showDirectoryPicker`).
- `src/utils/` — `sanitize.ts` (native `Element.setHTML()` + lazy code-split `DOMPurify` fallback + DOM highlight marks), `theme.ts`, `demoData.ts`.
- `src/manager/` — React 19 UI (`App.tsx`, `styles.css`, `components/*`).
- Git-ignored: `node_modules/`, `dist/`, `release/`, `.claude/settings.local.json`, `.agents/rules/claude-memory.md`, logs.

## Gemini Web RPC Facts (`BardFrontendService`)
Verified against live `boq-gemini-web-uiserver.BardChatUi` bundle (2026-12-17):
- Endpoint: `https://gemini.google.com/_/BardChatUi/data/batchexecute`
- `MaZiqc` (`ListConversations`): `[pageSize, cursor, [pinnedFlag, null, 1]]`.
  - Gemini partitions pinned (`pinnedFlag = 1`) and unpinned/recent (`pinnedFlag = 0`) conversations separately. Fetch both partitions and deduplicate by chat ID.
  - Deep pagination can return gRPC error `13` (`INTERNAL`) on larger page sizes. `client.ts` retries transient gRPC codes (`4`, `8`, `13`, `14`), steps down page size (`50` -> `20` -> `13`) on the failing cursor, and returns `{ items, partial: true, warning }` if still failing so already-fetched chats are preserved.
  - When `partial: true`, `ChatStore.reconcileList()` must NOT prune previously cached older chats.
- `hNvQHb` (`ListConversationTurns`): `["c_<id>", 100, cursor, 1, [0], [4], null, 1]`. Turns arrive newest-first; normalize to chronological order.
- `BU8M4c` (`BatchDeleteConversations`): `[["c_<id>", ...]]` (chunks of up to 100). Falls back to concurrent `GzXR5e` (`DeleteConversation`, `["c_<id>"]`) if a batch fails. No artificial throttling; rely on adaptive retry/backoff only on rate limits or transient errors.
- `YRqng` (`BatchPinConversations`): `[["c_<id>", ...], pinnedBool]` (chunks of up to 100).
- `CNgdBe` (`ListBots`): fetches Gem names for chats that only include a `gemId`.
- If Google rotates an RPC ID, inspect the public `https://gemini.google.com/app` HTML for the main `boq-gemini-web-uiserver.BardChatUi` JS bundle URL and search for `/BardFrontendService.ListConversations`, `ListConversationTurns`, `BatchDeleteConversations`, `DeleteConversation`, and `BatchPinConversations`.

## Extension & Web UI Rules
- **MV3 strictness:** Never add inline `<script>`, inline event handlers, `eval()`, `<all_urls>`, or global mutable state in `service-worker.ts`. Use `async`/`await` everywhere.
- **No DOM injection:** Keep `gemini.google.com` untouched (no `content_scripts`).
- **Dialogs:** Use native `<dialog>` opened with `showModal()`. Do not add `role="dialog"`, `aria-modal`, or body `overflow: hidden`. Keep `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop` (`overflow: hidden` on `::backdrop`). Focus `Cancel` (`autoFocus`) in destructive dialogs. Reset `dialog.returnValue = ''` on close.
- **Theme:** Keep `<meta name="color-scheme" content="light dark">` synced with `:root` `color-scheme` and `light-dark()` tokens.
- **Sanitization:** Use `safeSetHtml()` (native `Element.setHTML()` with lazy `DOMPurify` fallback) for all rendered chat Markdown.
- **Gmail clipboard copy:** Keep inline CSS styles on elements generated by `buildRichChatHtmlFragment()` because Gmail strips `<style>` blocks and CSS classes on paste.
- **Folder export gesture:** In `exportChatsToFolder()`, call `window.showDirectoryPicker()` immediately before any `await` on hydration or asset downloads so the user gesture is preserved.
- **Persistent selection:** Selections in `selectedIds` must persist across search and filter changes.

## Verification
- Run `npm test && npm run build` after code changes.
- In Vitest (`jsdom` + Node 26), `App.test.tsx` sets `IS_REACT_ACT_ENVIRONMENT = true`, mocks `HTMLDialogElement.prototype.showModal`/`close`, and provides an in-memory `localStorage` shim.
- For visual verification in headless Edge without touching user profiles, use an isolated `--user-data-dir=/tmp/...` with `manager.html?demo=1` and delete the temp directory afterward.

## Repository & Git Rules
- Commit and push only when the user asks. New commits only: no amend, no force-push.
- Use Conventional Commits written strictly from the user's perspective. Never add AI attribution, `Co-Authored-By:` trailers, or "Generated with" footers anywhere.
- Git hooks live in `.githooks/` (`pre-commit` runs `tsc --noEmit`, `npm test`, and shell syntax checks on staged scripts). Session-start hooks configure `core.hooksPath .githooks`.

## General Rules
- Communicate in short, direct ASD-STE100 technical English.
- Keep `AGENTS.md` under 24,000 bytes (`wc -c AGENTS.md`).
