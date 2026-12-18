# Chrome Web Store & Edge Add-ons Listing — Chat Manager for Gemini

> Last Updated: 2026-12-18

## Store Listing

**Extension Name** [REQUIRED]
Chat Manager for Gemini

**Short Description** [REQUIRED]
Search, filter, preview, export, pin, and bulk-delete your Google Gemini conversations in a dedicated manager tab.

**Detailed Description** [REQUIRED]
Manage, search, export, and clean up your Google Gemini conversations from one dedicated browser tab without altering the Gemini website.

FEATURES
• Full-text search across chat titles and message bodies, with highlighted snippets, title-only mode, exact "phrases", -exclude terms, and regular expressions
• Smart filters for date ranges, pinned status, conversation length, code blocks, images, Gems, and currently selected chats
• Persistent multi-selection across filter changes, Shift+Click range selection, Select all matching, Invert selection, and keyboard navigation (/, j/k, x, Enter, Esc)
• Split-pane preview with match highlighting, match jumper, collapsible reasoning blocks, and one-click Copy for email formatted cleanly for Gmail
• Export one or many chats to Markdown, JSON, or standalone HTML as a single file, ZIP archive, or directly into a local folder, with optional reasoning blocks and image downloads
• Bulk pin, unpin, and permanent delete with exact-count confirmation, pinned-chat protection, optional JSON backup before deleting, and live cancelable progress
• Light, Dark, and System color themes

HOW TO USE
1. Sign in to https://gemini.google.com/app in your browser.
2. Click the Chat Manager for Gemini toolbar icon or press Alt+Shift+G to open the manager tab.
3. Wait for your conversation list to load, then search, filter, preview, export, or clean up chats.
4. Use Pause, Resume, or Refresh at any time to control syncing while the manager tab is open.

PRIVACY
Chat Manager for Gemini is local-only and open source. Your conversations are stored strictly on your device and are never sent to the developer or any third-party server. The extension includes no ads, analytics, or tracking, and does not modify pages on gemini.google.com.

PERMISSIONS
• Access to gemini.google.com — reads your conversation list and messages while you are signed in, and applies pin, unpin, or delete actions you explicitly request.
• Access to googleusercontent.com and ggpht.com — downloads images attached to your conversations only when you export chats with image saving enabled.

DISCLAIMER
Unofficial, independent open-source extension. Not affiliated with, endorsed by, or sponsored by Google.

SUPPORT
Found a bug or have a suggestion? Open an issue at https://github.com/boskowski/gemini-chat-manager/issues or email boskowski@gmail.com.

Version 1.0.0 — Initial public release for Chrome and Microsoft Edge.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Browse, search, filter, export, pin, and delete a user's own Google Gemini conversations in a dedicated browser tab.

**Primary Language** [REQUIRED]
English

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon (CWS) [REQUIRED] | 128×128 PNG | ✅ Ready | `public/icons/icon-128.png` |
| Store Logo (Edge Add-ons) [REQUIRED] | 300×300 PNG | ✅ Ready | `store-assets/edge-logo-300.png` |
| Screenshot 1 [REQUIRED] | 1280×800 RGB24 PNG | ✅ Ready | `store-assets/screenshot-1-split-view.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 RGB24 PNG | ✅ Ready | `store-assets/screenshot-2-search-highlight.png` |
| Screenshot 3 [RECOMMENDED] | 1280×800 RGB24 PNG | ✅ Ready | `store-assets/screenshot-3-dark-export.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 RGB24 PNG | ✅ Ready | `store-assets/promo-440x280.png` |
| Marquee Promo Tile | 1400×560 | ⬜ Optional | — |

### Screenshot Notes
- `screenshot-1-split-view.png`: Light theme overview showing chat list, multi-selection bulk bar, filter controls, and split-pane conversation preview with code block and Copy for email / Export actions.
- `screenshot-2-search-highlight.png`: Full-text search (`IndexedDB`) with highlighted match snippets in the list and match counter (`Match 1 of 5`) in the preview pane.
- `screenshot-3-dark-export.png`: Dark theme with three chats selected and the Export dialog open (Markdown, JSON, HTML; Save to folder or Download ZIP).
- All screenshots are generated from synthetic demo data (`manager.html?demo=1`) with no personal account data.

---

## Permissions Justification

`manifest.json` requests **zero** API `"permissions"` (no `tabs`, no `storage`, no `<all_urls>`). Only three scoped `host_permissions` are declared:

| Permission | Type | Justification |
|------------|------|---------------|
| `https://gemini.google.com/*` | host_permissions | Required to read the signed-in user's Gemini conversation list and message contents into the dedicated manager tab, and to send pin, unpin, and delete requests explicitly triggered by the user. No content scripts are injected into gemini.google.com. |
| `https://*.googleusercontent.com/*` | host_permissions | Required to download conversation images when the user exports chats with the "Download and include images" option enabled so exported HTML, ZIP archives, and local folders remain readable offline. |
| `https://*.ggpht.com/*` | host_permissions | Required to download Google-hosted conversation media assets from ggpht.com when the user exports chats with the "Download and include images" option enabled. |

---

## Privacy & Data Use

### Data Collection

**Does the extension handle user data?** Yes — strictly locally on the user's device, directly between the user's browser and Google Gemini. Zero data is transmitted to the developer or third parties.

| Data Type | Handled? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|----------|-------------------------|---------|---------------------------|
| Personally identifiable info | No | No | — | No |
| Health info | No | No | — | No |
| Financial info | No | No | — | No |
| Authentication info | Yes (reads session tokens from `gemini.google.com` page HTML via existing browser cookies) | Only back to `gemini.google.com` | Authenticate requests to list, read, pin, and delete the user's own Gemini chats | No |
| Personal communications | No | No | — | No |
| Location | No | No | — | No |
| Web history | No | No | — | No |
| User activity | No | No | — | No |
| Website content | Yes (reads user's Gemini chat titles, messages, and exported images) | No (stored locally in browser storage; only user-triggered pin/delete sent back to `gemini.google.com`) | Search, filter, preview, copy, and export the user's own Gemini chats locally | No |

### Remote Code Declaration
- **Are you using remote code?** No. All JavaScript, CSS, and assets are bundled inside the extension package.

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

---

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://github.com/boskowski/gemini-chat-manager/blob/main/PRIVACY.md`

---

## Distribution

- **Visibility:** Public
- **Regions:** All regions
- **EU DSA Status (Chrome Web Store):** Non-trader (free personal open-source extension)

---

## Developer Info

- **Publisher Name** [REQUIRED]: boskowski
- **Contact Email** [REQUIRED]: `boskowski@gmail.com`
- **Support URL** [RECOMMENDED]: `https://github.com/boskowski/gemini-chat-manager/issues`
- **Homepage URL** [RECOMMENDED]: `https://github.com/boskowski/gemini-chat-manager`

---

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.0 | 2026-12-18 | Initial public release for Chrome Web Store and Microsoft Edge Add-ons | Draft |

---

## Review Notes (Copy into CWS Review Notes & Edge Partner Center Notes for Certification)

```
Testing instructions for reviewers:
1. Sign in to a Google account at https://gemini.google.com/app (ensure at least one Gemini conversation exists).
2. Click the "Chat Manager for Gemini" toolbar icon or press Alt+Shift+G.
3. A dedicated manager tab opens and syncs your conversation list locally.
4. Test search, filters, split-pane preview, "Copy for email", Export (Markdown/JSON/HTML), Pin/Unpin, and Delete (deletion requires explicit confirmation).
5. Clicking the toolbar icon again focuses the existing manager tab.
6. The extension injects zero content scripts into gemini.google.com, collects zero analytics, and transmits no data to any developer or third-party server.
```

### Known Issues / Limitations
- Requires an active browser session signed in to `https://gemini.google.com/app` (single default Google account per browser profile).
- Uses Gemini's web endpoints; if Google changes web endpoint IDs, an extension update may be required.

### Rejection History
<!--
| Date | Store | Reason | Fix Applied | Resubmitted |
|------|-------|--------|-------------|-------------|
-->
