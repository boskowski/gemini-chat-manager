import type { ExportFormat } from '../types/chat';

export function formatIsoDate(epochMs: number): string {
  const d = new Date(epochMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function slugifyTitle(title: string, maxLength = 64): string {
  const normalized = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/, '');
  return normalized || 'untitled-chat';
}

export function extensionForFormat(format: ExportFormat): string {
  switch (format) {
    case 'markdown':
      return 'md';
    case 'json':
      return 'json';
    case 'html':
      return 'html';
  }
}

export function mimeForFormat(format: ExportFormat): string {
  switch (format) {
    case 'markdown':
      return 'text/markdown;charset=utf-8';
    case 'json':
      return 'application/json;charset=utf-8';
    case 'html':
      return 'text/html;charset=utf-8';
  }
}

export function createUniqueFilenameGenerator() {
  const used = new Set<string>();

  return function nextFilename(title: string, updatedAt: number, ext: string): string {
    const base = `${formatIsoDate(updatedAt)}_${slugifyTitle(title)}`;
    let candidate = `${base}.${ext}`;
    let counter = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base}-${counter}.${ext}`;
      counter++;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
}
