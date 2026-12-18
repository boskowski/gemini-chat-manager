import { marked } from 'marked';
import { isAllowedGoogleImageUrl } from './imageHosts';

marked.setOptions({
  gfm: true,
  breaks: true,
});

const ALLOWED_ELEMENTS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'blockquote',
  'ul', 'ol', 'li',
  'pre', 'code', 'span',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'sub', 'sup',
  'a', 'img',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'details', 'summary', 'div',
];

const ALLOWED_ATTRIBUTES = [
  'href', 'title', 'alt', 'src', 'class', 'target', 'rel', 'open', 'colspan', 'rowspan', 'referrerpolicy',
];

let domPurifyPromise: Promise<typeof import('dompurify').default> | null = null;

async function getDOMPurify(): Promise<typeof import('dompurify').default> {
  if (!domPurifyPromise) {
    domPurifyPromise = import('dompurify').then((m) => m.default);
  }
  return domPurifyPromise;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Normalizes <Image> tags (Gemini's custom tag, which HTML parsers alias to <img>)
 * and replaces any <img>/<Image> whose src is not an allowlisted Google image URL
 * BEFORE HTML parsing so the browser never issues broken or third-party image requests.
 */
export function stripUnresolvableImages(rawHtml: string): string {
  if (!rawHtml || !/<(?:img|image)\b/i.test(rawHtml)) return rawHtml;
  return rawHtml.replace(/<(?:img|image)\b([^>]*?)\/?>/gi, (_full, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? '').trim();
    if (isAllowedGoogleImageUrl(src)) return `<img${attrs}/>`;

    const captionMatch = attrs.match(/\bcaption\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const titleMatch = attrs.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const label = (
      captionMatch?.[1] ??
      captionMatch?.[2] ??
      altMatch?.[1] ??
      altMatch?.[2] ??
      titleMatch?.[1] ??
      titleMatch?.[2] ??
      ''
    ).trim();
    return label ? `<span class="img-placeholder">[Image: ${escapeHtml(label)}]</span>` : '';
  });
}

export function renderMarkdownToRawHtml(markdown: string): string {
  if (!markdown) return '';
  const html = marked.parse(markdown, { async: false }) as string;
  return stripUnresolvableImages(html);
}

/**
 * Safely renders untrusted HTML into a DOM element using the native Sanitizer API
 * (Element.prototype.setHTML) when available, falling back to lazy-loaded DOMPurify.
 */
export async function safeSetHtml(el: HTMLElement, rawHtml: string): Promise<void> {
  const safeInput = stripUnresolvableImages(rawHtml);
  const anyEl = el as HTMLElement & {
    setHTML?: (html: string, opts?: { sanitizer?: unknown }) => void;
  };

  if ('setHTML' in Element.prototype && typeof anyEl.setHTML === 'function') {
    try {
      anyEl.setHTML(safeInput, {
        sanitizer: {
          elements: ALLOWED_ELEMENTS,
          attributes: ALLOWED_ATTRIBUTES,
        },
      });
    } catch {
      const DOMPurify = await getDOMPurify();
      el.innerHTML = DOMPurify.sanitize(safeInput, {
        ALLOWED_TAGS: ALLOWED_ELEMENTS,
        ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
      });
    }
  } else {
    const DOMPurify = await getDOMPurify();
    el.innerHTML = DOMPurify.sanitize(safeInput, {
      ALLOWED_TAGS: ALLOWED_ELEMENTS,
      ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
    });
  }

  // Enforce safe external link targets after sanitization
  for (const anchor of el.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') ?? '';
    if (!/^https?:\/\//i.test(href) && !href.startsWith('mailto:') && !href.startsWith('#')) {
      anchor.removeAttribute('href');
    } else {
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    }
  }

  // Belt-and-suspenders guard against any remaining non-allowlisted img[src]
  for (const img of el.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (!isAllowedGoogleImageUrl(src)) {
      img.remove();
    } else {
      img.setAttribute('referrerpolicy', 'no-referrer');
    }
  }
}

/**
 * Sanitizes HTML string for offline export / clipboard copy.
 */
export async function sanitizeHtmlString(rawHtml: string, allowStyleAttr = false): Promise<string> {
  const DOMPurify = await getDOMPurify();
  const attrs = allowStyleAttr ? [...ALLOWED_ATTRIBUTES, 'style'] : ALLOWED_ATTRIBUTES;
  return DOMPurify.sanitize(stripUnresolvableImages(rawHtml), {
    ALLOWED_TAGS: ALLOWED_ELEMENTS,
    ALLOWED_ATTR: attrs,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  });
}

/**
 * Highlights regex matches inside text nodes of a container element without corrupting DOM structure.
 * Returns the list of inserted <mark> elements for jump-to-match navigation.
 */
export function applyDomHighlights(container: HTMLElement, regex: RegExp | null): HTMLElement[] {
  // First unwrap any previous highlight marks
  for (const old of container.querySelectorAll('mark.search-hit')) {
    const parent = old.parentNode;
    if (parent) {
      parent.replaceChild(document.createTextNode(old.textContent ?? ''), old);
      parent.normalize();
    }
  }

  if (!regex) return [];

  const marks: HTMLElement[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parentEl = node.parentElement;
    if (!parentEl) continue;
    if (parentEl.tagName === 'SCRIPT' || parentEl.tagName === 'STYLE') continue;
    if (node.nodeValue && node.nodeValue.trim().length > 0) {
      textNodes.push(node as Text);
    }
  }

  for (const textNode of textNodes) {
    const text = textNode.nodeValue ?? '';
    const localRe = new RegExp(regex.source, 'gi');
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let frag: DocumentFragment | null = null;

    while ((match = localRe.exec(text)) !== null) {
      if (match[0].length === 0) {
        localRe.lastIndex++;
        continue;
      }
      if (!frag) frag = document.createDocumentFragment();
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.textContent = match[0];
      frag.appendChild(mark);
      marks.push(mark);
      lastIndex = match.index + match[0].length;
    }

    if (frag) {
      if (lastIndex < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex)));
      }
      textNode.parentNode?.replaceChild(frag, textNode);
    }
  }

  return marks;
}
