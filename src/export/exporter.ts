import { strToU8, zipSync, type Zippable } from 'fflate';
import type { ChatRecord, ExportOptions } from '../types/chat';
import { isAllowedGoogleImageUrl, isCredentialedGoogleImageUrl } from '../utils/imageHosts';
import {
  createUniqueFilenameGenerator,
  extensionForFormat,
  formatIsoDate,
  mimeForFormat,
} from './filename';
import { formatChatToStandaloneHtml } from './html';
import { formatChatToJson } from './json';
import { formatChatToMarkdown, type AssetResolutionMap } from './markdown';

export interface ExportProgress {
  stage: 'hydrating' | 'assets' | 'formatting' | 'writing' | 'done';
  completed: number;
  total: number;
  detail?: string;
}

export interface ExportOutcome {
  exportedCount: number;
  downloadedImages: number;
  failedImages: number;
  outputLabel: string;
}

interface BinaryAsset {
  relativePath: string; // e.g. "assets/img-1.png"
  bytes: Uint8Array;
  mimeType: string;
}

function guessExtFromMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  if (lower.includes('svg')) return 'svg';
  return 'png';
}

function bytesToDataUri(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

async function fetchChatImages(
  chats: ChatRecord[],
  embedAsDataUri: boolean,
  onProgress?: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<{
  assetsByUrl: Map<string, string>;
  binaryAssets: BinaryAsset[];
  downloadedImages: number;
  failedImages: number;
}> {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const chat of chats) {
    for (const turn of chat.turns) {
      for (const att of [...turn.userAttachments, ...turn.modelImages]) {
        if (att.url && isAllowedGoogleImageUrl(att.url) && !seen.has(att.url)) {
          seen.add(att.url);
          urls.push(att.url);
        }
      }
    }
  }

  const assetsByUrl = new Map<string, string>();
  const binaryAssets: BinaryAsset[] = [];
  let downloadedImages = 0;
  let failedImages = 0;

  if (urls.length === 0) {
    return { assetsByUrl, binaryAssets, downloadedImages, failedImages };
  }

  let completed = 0;
  let cursor = 0;
  const CONCURRENCY = 5;

  const worker = async (): Promise<void> => {
    while (cursor < urls.length) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const idx = cursor++;
      const url = urls[idx];
      try {
        const res = await fetch(url, {
          credentials: isCredentialedGoogleImageUrl(url) ? 'include' : 'omit',
          referrerPolicy: 'no-referrer',
          signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const mimeType = res.headers.get('content-type')?.split(';')[0] || 'image/png';
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        downloadedImages++;

        if (embedAsDataUri) {
          assetsByUrl.set(url, bytesToDataUri(bytes, mimeType));
        } else {
          const ext = guessExtFromMime(mimeType);
          const rel = `assets/image-${String(idx + 1).padStart(3, '0')}.${ext}`;
          assetsByUrl.set(url, rel);
          binaryAssets.push({ relativePath: rel, bytes, mimeType });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        failedImages++;
      } finally {
        completed++;
        onProgress?.({
          stage: 'assets',
          completed,
          total: urls.length,
          detail: `Downloading images (${completed}/${urls.length})…`,
        });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, urls.length) }, () => worker()),
  );

  return { assetsByUrl, binaryAssets, downloadedImages, failedImages };
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 5000);
}

async function formatChatContent(
  chat: ChatRecord,
  options: ExportOptions,
  assetMap?: AssetResolutionMap,
): Promise<string> {
  switch (options.format) {
    case 'markdown':
      return formatChatToMarkdown(chat, options, assetMap);
    case 'json':
      return formatChatToJson(chat, options, assetMap);
    case 'html':
      return formatChatToStandaloneHtml(chat, options, assetMap);
  }
}

export interface ExportRunnerDeps {
  ensureHydrated: (chat: ChatRecord, signal?: AbortSignal) => Promise<ChatRecord>;
  onProgress?: (p: ExportProgress) => void;
  signal?: AbortSignal;
}

async function prepareExportArtifacts(
  chats: ChatRecord[],
  options: ExportOptions,
  deps: ExportRunnerDeps,
): Promise<{
  files: Array<{ filename: string; content: string }>;
  binaryAssets: BinaryAsset[];
  downloadedImages: number;
  failedImages: number;
}> {
  const hydrated: ChatRecord[] = [];
  for (let i = 0; i < chats.length; i++) {
    if (deps.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const c = chats[i];
    deps.onProgress?.({
      stage: 'hydrating',
      completed: i + 1,
      total: chats.length,
      detail: `Preparing chat ${i + 1}/${chats.length}…`,
    });
    if (c.indexStatus === 'indexed') {
      hydrated.push(c);
    } else {
      try {
        hydrated.push(await deps.ensureHydrated(c, deps.signal));
      } catch {
        // Export whatever metadata/turns exist if hydration fails
        hydrated.push(c);
      }
    }
  }

  let assetMap: AssetResolutionMap | undefined;
  let binaryAssets: BinaryAsset[] = [];
  let downloadedImages = 0;
  let failedImages = 0;

  if (options.downloadImages) {
    const embedAsDataUri = options.format === 'html';
    const imgRes = await fetchChatImages(
      hydrated,
      embedAsDataUri,
      deps.onProgress,
      deps.signal,
    );
    assetMap = { byUrl: imgRes.assetsByUrl };
    binaryAssets = imgRes.binaryAssets;
    downloadedImages = imgRes.downloadedImages;
    failedImages = imgRes.failedImages;
  }

  const nextName = createUniqueFilenameGenerator();
  const ext = extensionForFormat(options.format);
  const files: Array<{ filename: string; content: string }> = [];

  for (let i = 0; i < hydrated.length; i++) {
    if (deps.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const chat = hydrated[i];
    const filename = nextName(chat.title, chat.updatedAt, ext);
    const content = await formatChatContent(chat, options, assetMap);
    files.push({ filename, content });
    deps.onProgress?.({
      stage: 'formatting',
      completed: i + 1,
      total: hydrated.length,
      detail: `Formatting ${i + 1}/${hydrated.length}…`,
    });
  }

  return { files, binaryAssets, downloadedImages, failedImages };
}

/**
 * Exports chats as a single file (when 1 chat & no external asset files) or a ZIP archive.
 */
export async function exportChatsAsDownload(
  chats: ChatRecord[],
  options: ExportOptions,
  deps: ExportRunnerDeps,
): Promise<ExportOutcome> {
  const { files, binaryAssets, downloadedImages, failedImages } =
    await prepareExportArtifacts(chats, options, deps);

  deps.onProgress?.({
    stage: 'writing',
    completed: 1,
    total: 1,
    detail: 'Creating download…',
  });

  if (files.length === 1 && binaryAssets.length === 0) {
    const file = files[0];
    const blob = new Blob([file.content], { type: mimeForFormat(options.format) });
    triggerBrowserDownload(blob, file.filename);
    deps.onProgress?.({ stage: 'done', completed: 1, total: 1 });
    return {
      exportedCount: 1,
      downloadedImages,
      failedImages,
      outputLabel: file.filename,
    };
  }

  const zipTree: Zippable = {};
  for (const f of files) {
    zipTree[f.filename] = strToU8(f.content);
  }
  for (const asset of binaryAssets) {
    // Store already-compressed images at level 0 for speed
    zipTree[asset.relativePath] = [asset.bytes, { level: 0 }];
  }

  const zipped = zipSync(zipTree, { level: 6 });
  const zipBytes = new Uint8Array(zipped.byteLength);
  zipBytes.set(zipped);
  const zipName = `gemini-chats_${formatIsoDate(Date.now())}_${files.length}.zip`;
  const blob = new Blob([zipBytes], { type: 'application/zip' });
  triggerBrowserDownload(blob, zipName);

  deps.onProgress?.({ stage: 'done', completed: files.length, total: files.length });
  return {
    exportedCount: files.length,
    downloadedImages,
    failedImages,
    outputLabel: zipName,
  };
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsFolderExport(): boolean {
  return typeof window !== 'undefined' && typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

/**
 * Exports chats directly into a user-selected local folder using the File System Access API.
 */
export async function exportChatsToFolder(
  chats: ChatRecord[],
  options: ExportOptions,
  deps: ExportRunnerDeps,
): Promise<ExportOutcome> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) {
    throw new Error('Folder export is not supported in this browser.');
  }

  // Must invoke picker immediately during user gesture before any async work!
  const rootHandle = await picker({ mode: 'readwrite' });

  const { files, binaryAssets, downloadedImages, failedImages } =
    await prepareExportArtifacts(chats, options, deps);

  const totalWrites = files.length + binaryAssets.length;
  let written = 0;

  for (const f of files) {
    if (deps.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const fileHandle = await rootHandle.getFileHandle(f.filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(f.content);
    await writable.close();
    written++;
    deps.onProgress?.({
      stage: 'writing',
      completed: written,
      total: totalWrites,
      detail: `Saving ${f.filename}…`,
    });
  }

  if (binaryAssets.length > 0) {
    const assetsDir = await rootHandle.getDirectoryHandle('assets', { create: true });
    for (const asset of binaryAssets) {
      if (deps.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const basename = asset.relativePath.replace(/^assets\//, '');
      const fileHandle = await assetsDir.getFileHandle(basename, { create: true });
      const writable = await fileHandle.createWritable();
      const copy = new Uint8Array(asset.bytes.byteLength);
      copy.set(asset.bytes);
      await writable.write(copy);
      await writable.close();
      written++;
      deps.onProgress?.({
        stage: 'writing',
        completed: written,
        total: totalWrites,
        detail: `Saving ${asset.relativePath}…`,
      });
    }
  }

  deps.onProgress?.({ stage: 'done', completed: totalWrites, total: totalWrites });
  return {
    exportedCount: files.length,
    downloadedImages,
    failedImages,
    outputLabel: rootHandle.name,
  };
}
