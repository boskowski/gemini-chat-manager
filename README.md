# Chat Manager for Gemini

Manifest V3 browser extension for **Google Chrome** and **Microsoft Edge** to browse, search, filter, preview, pin, export, and bulk-delete conversations from `https://gemini.google.com/app` in a dedicated manager tab.

> Unofficial, independent open-source project. Not affiliated with, endorsed by, or sponsored by Google.

## Features

- Dedicated full-tab manager opened from the browser toolbar icon or `Alt+Shift+G` (zero DOM modifications or content scripts on `gemini.google.com`).
- Two-stage sync while the manager tab is open: loads the full chat list immediately, then indexes message bodies locally into IndexedDB with Pause/Resume and Refresh controls.
- Full-text search across titles and message bodies, with highlighted snippets, Title-only toggle, exact `"phrases"`, `-exclude` terms, and Regex mode (`.*`).
- Filters for date range (presets + custom From/To), pinned state, conversation length, code blocks, images/attachments, Gems, and `Selected (N)`.
- Persistent multi-selection across search/filter changes with `Shift+Click` range select, `Select all matching`, `Invert`, and keyboard navigation (`/`, `j`/`k`, `x`, `Enter`, `Esc`).
- Split-pane chat preview with match highlighting, match jumper, collapsible reasoning blocks, and one-click **Copy for email** (inline-styled HTML for pasting cleanly into Gmail).
- Export single or multiple chats to Markdown (`.md` with YAML frontmatter), JSON (`.json`), or Standalone HTML (`.html`), packaged as a single file, ZIP archive, or saved directly to a local folder. Optional toggles for reasoning blocks and downloading/embedding images.
- Permanent deletion using Gemini's batch delete endpoint with exact-count confirmation, pinned-chat exclusion toggle, optional JSON backup before deleting, collapsible review list, live progress, and Cancel support.

## Privacy

All synced conversation data stays strictly on your device in browser-local storage. The extension uses zero analytics, zero third-party servers, and zero API permissions (only scoped host access to `gemini.google.com`, `*.googleusercontent.com`, and `*.ggpht.com`). See [PRIVACY.md](PRIVACY.md).

## Build & Package

```bash
npm install
npm test
npm run build
npm run pack
```

`npm run pack` builds `dist/` and outputs a clean store-ready ZIP in `release/`.

## Install Unpacked (Chrome or Microsoft Edge)

1. Run `npm install && npm run build`.
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge) in a profile signed in to `https://gemini.google.com/app`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `dist/` directory.
5. Click the **Chat Manager for Gemini** toolbar icon (or press `Alt+Shift+G`).

## Offline Demo Mode

Preview the UI with synthetic sample data without signing in to Gemini:

```bash
npm run build
npx vite preview --host 127.0.0.1 --port 4173
```

Open `http://127.0.0.1:4173/manager.html?demo=1`.

## License

[MIT](LICENSE)
