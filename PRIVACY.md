# Privacy Policy for Chat Manager for Gemini

**Last updated:** 2026-12-18

Chat Manager for Gemini is an independent, open-source browser extension for Google Chrome and Microsoft Edge. It is not affiliated with, endorsed by, or sponsored by Google.

## What Data the Extension Accesses

When you open the Chat Manager tab while signed in to `https://gemini.google.com/app`, the extension reads your Gemini conversation data through your active browser session:

- Conversation titles, IDs, timestamps, pinned status, and Gem labels
- Conversation prompts, model responses, thinking blocks, citations, and attached image URLs
- Image files hosted on Google image domains (`*.googleusercontent.com`, `*.ggpht.com`, and `encrypted-tbn*.gstatic.com`), displayed when you preview a conversation and downloaded when you export conversations with the "Download and include images" option enabled
- Your chosen appearance theme (System, Light, or Dark)

## How Data Is Stored

- All synced conversation data is stored **locally on your device** inside your browser's extension storage (`IndexedDB`) to enable fast offline search and filtering.
- Your theme preference is stored locally in `localStorage`.
- The extension does **not** operate any backend server, cloud sync, analytics, telemetry, crash reporting, or advertising service.

## How Data Is Used

Your conversation data is used solely to provide the extension's core features on your device:

- Listing, searching, filtering, and previewing your Gemini conversations
- Copying formatted conversations to your clipboard
- Exporting conversations to Markdown, JSON, or HTML files on your device
- Pinning, unpinning, or permanently deleting conversations on `gemini.google.com` when you explicitly trigger those actions

## Network Requests and Third-Party Services

The extension communicates **only** with Google's Gemini and image domains (`https://gemini.google.com/*`, `https://*.googleusercontent.com/*`, `https://*.ggpht.com/*`, and `https://encrypted-tbn*.gstatic.com/*`) using your existing browser session cookies where required. No data is ever transmitted to the developer or to any third party.

## Data Sharing and Sale

Chat Manager for Gemini does not sell, rent, transfer, or share user data with any third party, and does not use user data for advertising, profiling, or creditworthiness purposes.

## Data Retention and Deletion

- Cached conversation data remains on your device only until you clear it or uninstall the extension.
- You can erase all locally cached conversation data at any time by opening **Settings -> Clear local cache** inside the extension.
- Uninstalling the extension removes all extension-local storage from your browser.
- Exporting files saves them only to locations you choose on your own computer.

## Changes to This Policy

If the extension's data practices change, this policy will be updated in the public repository with a new "Last updated" date.

## Contact

For privacy questions or support:

- Email: `boskowski@gmail.com`
- Issue tracker: `https://github.com/boskowski/gemini-chat-manager/issues`
