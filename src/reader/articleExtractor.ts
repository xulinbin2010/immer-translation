import { Readability } from '@mozilla/readability';
import DOMPurify from 'dompurify';
import {
  findPlainTextSourcePre,
  renderPlainTextDocumentHtml,
} from '../dom/plainTextDocument';
import { getPageDisplayLabel } from '../utils/urlPolicy';

export interface ExtractedArticle {
  title: string;
  byline?: string;
  siteName?: string;
  publishedTime?: string;
  excerpt?: string;
  contentHtml: string;
  textLength: number;
  estimatedMinutes: number;
  url: string;
  extractorSource:
    | 'adapter-x-article'
    | 'adapter-github'
    | 'adapter-wechat'
    | 'adapter-plain-text'
    | 'readability'
    | 'fallback';
}

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'figure',
  'figcaption',
  'img',
  'picture',
  'source',
  'a',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'span',
  'div',
  'section',
  'article',
  'kbd',
  'var',
  'samp',
  'abbr',
  'cite',
  'q',
  'details',
  'summary',
  'math',
  'semantics',
  'mrow',
  'mi',
  'mo',
  'mn',
  'msup',
  'msub',
  'mfrac',
];

const ALLOWED_ATTR = [
  'href',
  'src',
  'srcset',
  'alt',
  'title',
  'width',
  'height',
  'colspan',
  'rowspan',
  'target',
  'rel',
  'lang',
  'dir',
  'class',
  'translate',
];

/**
 * Strip previously injected ImmerTranslate nodes from a cloned subtree/document
 * so Reader Mode always extracts clean original text without duplicating translations.
 */
function stripInjectedTranslationNodes(root: ParentNode): void {
  root
    .querySelectorAll(
      '[data-it-wrapper], immer-translate-ui, immer-translate-reader, [data-it-ui], .it-yt-overlay'
    )
    .forEach((el) => el.remove());

  root.querySelectorAll('[data-it-orig="1"]').forEach((origSpan) => {
    const parent = origSpan.parentNode;
    if (!parent) return;
    while (origSpan.firstChild) {
      parent.insertBefore(origSpan.firstChild, origSpan);
    }
    origSpan.remove();
  });

  root.querySelectorAll('[data-it-state], [data-it-wrapped-orig], .it-only-translated').forEach((el) => {
    el.removeAttribute('data-it-state');
    el.removeAttribute('data-it-wrapped-orig');
    el.classList.remove('it-only-translated');
  });
}

function resolveUrl(raw: string | null, baseUrl: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('vbscript:')) {
    return null;
  }
  try {
    return new URL(trimmed, baseUrl).href;
  } catch {
    return trimmed;
  }
}

function isPlaceholderImageSrc(src: string | null): boolean {
  if (!src) return true;
  const trimmed = src.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:image/svg+xml') || trimmed.startsWith('data:image/gif')) return true;
  return false;
}

function normalizeImagesAndLinks(container: HTMLElement, baseUrl: string): void {
  container.querySelectorAll('img').forEach((img) => {
    const lazySrc =
      img.getAttribute('data-src') ||
      img.getAttribute('data-original') ||
      img.getAttribute('data-lazy-src') ||
      img.getAttribute('data-actualsrc');
    const currentSrc = img.getAttribute('src');
    const bestSrc =
      lazySrc && isPlaceholderImageSrc(currentSrc) ? lazySrc : currentSrc || lazySrc;
    const resolved = resolveUrl(bestSrc, baseUrl);
    if (resolved) {
      img.setAttribute('src', resolved);
    }
    img.removeAttribute('loading');
  });

  container.querySelectorAll('a[href]').forEach((a) => {
    const href = resolveUrl(a.getAttribute('href'), baseUrl);
    if (href) {
      a.setAttribute('href', href);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else {
      a.removeAttribute('href');
    }
  });
}

function sanitizeArticleHtml(rawHtml: string, baseUrl: string): { html: string; textLength: number } {
  const clean = DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select'],
  });

  const wrapper = document.createElement('div');
  wrapper.innerHTML = clean;
  normalizeImagesAndLinks(wrapper, baseUrl);

  // Drop empty paragraphs / divs left over after sanitization
  wrapper.querySelectorAll('p, div').forEach((el) => {
    const hasMedia = Boolean(el.querySelector('img, picture, pre, table, hr'));
    if (!hasMedia && !(el.textContent ?? '').trim()) {
      el.remove();
    }
  });

  const textLength = (wrapper.textContent ?? '').replace(/\s+/g, ' ').trim().length;
  return {
    html: wrapper.innerHTML,
    textLength,
  };
}

function estimateReadingMinutes(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 1;
  const cjkChars = (trimmed.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
  const nonCjkWords = trimmed
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  const minutes = cjkChars / 320 + nonCjkWords / 220;
  return Math.max(1, Math.round(minutes));
}

function getMetaContent(doc: Document, selectors: string[]): string | undefined {
  for (const sel of selectors) {
    const val = doc.querySelector(sel)?.getAttribute('content')?.trim();
    if (val) return val;
  }
  return undefined;
}

/**
 * Adapter 1: X (Twitter) Articles (Draft.js longform rich text)
 */
function tryExtractXArticle(doc: Document, baseUrl: string, hostname: string): ExtractedArticle | null {
  const richView = doc.querySelector('[data-testid="twitterArticleRichTextView"]');
  if (!richView) return null;
  if (hostname && !/(^|\.)(x|twitter)\.com$/i.test(hostname)) return null;

  const clonedRich = richView.cloneNode(true) as HTMLElement;
  stripInjectedTranslationNodes(clonedRich);

  const titleEl = doc.querySelector('[data-testid="twitter-article-title"]');
  const titleClone = titleEl ? (titleEl.cloneNode(true) as HTMLElement) : null;
  if (titleClone) stripInjectedTranslationNodes(titleClone);
  const title =
    titleClone?.textContent?.trim() ||
    doc.title.replace(/\s*\/\s*X\s*$/i, '').trim() ||
    'X Article';

  const byline =
    doc.querySelector('[data-testid="User-Name"]')?.textContent?.replace(/\s+/g, ' ').trim() ||
    undefined;

  const out = doc.createElement('div');
  const contentsRoot =
    clonedRich.querySelector('[data-contents="true"]') ??
    clonedRich.querySelector('.public-DraftEditor-content') ??
    clonedRich;

  const extractDraftInlineHtml = (node: Element): string => {
    const draftBlock = node.querySelector('.public-DraftStyleDefault-block');
    const source = draftBlock ?? node;
    const temp = doc.createElement('div');
    temp.innerHTML = source.innerHTML;
    // Unwrap nested structural <div> wrappers so HTML5 <p>/<h2> parsers don't split the block
    let nestedDiv = temp.querySelector('div');
    while (nestedDiv) {
      const parent = nestedDiv.parentNode;
      if (!parent) break;
      while (nestedDiv.firstChild) {
        parent.insertBefore(nestedDiv.firstChild, nestedDiv);
      }
      nestedDiv.remove();
      nestedDiv = temp.querySelector('div');
    }
    return temp.innerHTML;
  };

  const appendBlockFromDraft = (node: Element) => {
    // Code block
    if (node.matches('[data-testid="markdown-code-block"], pre')) {
      const pre = doc.createElement('pre');
      const code = doc.createElement('code');
      code.textContent = node.textContent ?? '';
      pre.appendChild(code);
      out.appendChild(pre);
      return;
    }

    // Image / media figure
    const imgs = Array.from(node.querySelectorAll('img'));
    if (imgs.length > 0 && !(node.textContent ?? '').trim()) {
      for (const img of imgs) {
        const figure = doc.createElement('figure');
        figure.appendChild(img.cloneNode(true));
        out.appendChild(figure);
      }
      return;
    }

    const tag = node.tagName.toUpperCase();
    if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'BLOCKQUOTE') {
      const semantic = doc.createElement(tag.toLowerCase());
      semantic.innerHTML = extractDraftInlineHtml(node);
      out.appendChild(semantic);
      return;
    }

    if (tag === 'UL' || tag === 'OL') {
      const list = doc.createElement(tag.toLowerCase());
      for (const li of Array.from(node.querySelectorAll(':scope > li'))) {
        const cleanLi = doc.createElement('li');
        cleanLi.innerHTML = extractDraftInlineHtml(li);
        list.appendChild(cleanLi);
      }
      if (list.children.length > 0) out.appendChild(list);
      return;
    }

    if (node.matches('[data-block="true"], .longform-unstyled, .public-DraftStyleDefault-block, p')) {
      const text = (node.textContent ?? '').trim();
      if (!text && imgs.length === 0) return;
      const p = doc.createElement('p');
      p.innerHTML = extractDraftInlineHtml(node);
      out.appendChild(p);
      return;
    }

    // Recurse into generic wrapper divs
    if (node.children.length > 0) {
      for (const child of Array.from(node.children)) {
        appendBlockFromDraft(child);
      }
    }
  };

  for (const child of Array.from(contentsRoot.children)) {
    appendBlockFromDraft(child);
  }

  // Fallback to clonedRich innerHTML if block traversal found little
  const rawHtml =
    (out.textContent ?? '').trim().length >= 40 ? out.innerHTML : clonedRich.innerHTML;
  const { html, textLength } = sanitizeArticleHtml(rawHtml, baseUrl);
  if (textLength < 20) return null;

  return {
    title,
    byline,
    siteName: 'X',
    contentHtml: html,
    textLength,
    estimatedMinutes: estimateReadingMinutes(out.textContent ?? ''),
    url: baseUrl,
    extractorSource: 'adapter-x-article',
  };
}

/**
 * Adapter 2: GitHub Markdown (README / Wiki / Issue body)
 */
function tryExtractGitHubMarkdown(doc: Document, baseUrl: string, hostname: string): ExtractedArticle | null {
  if (!/(^|\.)github\.com$/i.test(hostname)) return null;

  const candidates = Array.from(doc.querySelectorAll('.markdown-body')).filter(
    (el): el is HTMLElement => el instanceof HTMLElement
  );
  if (candidates.length === 0) return null;

  // Pick the largest .markdown-body (typically README or main document)
  let best = candidates[0];
  let bestLen = (best.textContent ?? '').trim().length;
  for (const c of candidates.slice(1)) {
    const len = (c.textContent ?? '').trim().length;
    if (len > bestLen) {
      best = c;
      bestLen = len;
    }
  }
  if (bestLen < 80) return null;

  const cloned = best.cloneNode(true) as HTMLElement;
  stripInjectedTranslationNodes(cloned);
  cloned.querySelectorAll('.anchor, .octicon-link, clipboard-copy').forEach((el) => el.remove());

  const firstHeading = cloned.querySelector('h1');
  const title =
    firstHeading?.textContent?.trim() ||
    doc.querySelector('strong[itemprop="name"] a')?.textContent?.trim() ||
    doc.title;
  if (firstHeading && firstHeading.textContent?.trim() === title) {
    firstHeading.remove();
  }

  const { html, textLength } = sanitizeArticleHtml(cloned.innerHTML, baseUrl);
  if (textLength < 40) return null;

  return {
    title,
    siteName: 'GitHub',
    contentHtml: html,
    textLength,
    estimatedMinutes: estimateReadingMinutes(cloned.textContent ?? ''),
    url: baseUrl,
    extractorSource: 'adapter-github',
  };
}

/**
 * Adapter 3: WeChat Official Account Articles (mp.weixin.qq.com)
 */
function tryExtractWeChatArticle(doc: Document, baseUrl: string): ExtractedArticle | null {
  const contentEl = doc.querySelector('#js_content');
  if (!(contentEl instanceof HTMLElement)) return null;

  const cloned = contentEl.cloneNode(true) as HTMLElement;
  stripInjectedTranslationNodes(cloned);

  const title = doc.querySelector('#activity-name')?.textContent?.trim() || doc.title;
  const byline = doc.querySelector('#js_name')?.textContent?.trim() || undefined;
  const publishedTime = doc.querySelector('#publish_time')?.textContent?.trim() || undefined;

  const { html, textLength } = sanitizeArticleHtml(cloned.innerHTML, baseUrl);
  if (textLength < 40) return null;

  return {
    title,
    byline,
    siteName: '微信公众号',
    publishedTime,
    contentHtml: html,
    textLength,
    estimatedMinutes: estimateReadingMinutes(cloned.textContent ?? ''),
    url: baseUrl,
    extractorSource: 'adapter-wechat',
  };
}

/**
 * Adapter 4: Browser-rendered plain-text / Markdown documents (e.g. file://*.md, raw .md/.txt URLs)
 */
function tryExtractPlainTextDocument(doc: Document, baseUrl: string, hostname: string): ExtractedArticle | null {
  const pre = findPlainTextSourcePre(doc, baseUrl);
  if (!pre) return null;

  const rawText = pre.textContent ?? '';
  if (rawText.trim().length < 20) return null;

  const rendered = renderPlainTextDocumentHtml(rawText, baseUrl);
  const wrapper = doc.createElement('div');
  wrapper.innerHTML = rendered.html;

  const title = rendered.title || doc.title || getPageDisplayLabel(baseUrl) || 'Untitled';
  const firstHeading = wrapper.querySelector('h1');
  if (firstHeading && firstHeading.textContent?.trim() === title) {
    firstHeading.remove();
  }

  const { html, textLength } = sanitizeArticleHtml(wrapper.innerHTML, baseUrl);
  if (textLength < 20) return null;

  return {
    title,
    siteName: hostname || (rendered.isMarkdown ? '本地 Markdown' : '本地文本'),
    contentHtml: html,
    textLength,
    estimatedMinutes: estimateReadingMinutes(rawText),
    url: baseUrl,
    extractorSource: 'adapter-plain-text',
  };
}

/**
 * Fallback: pick largest <article>, <main>, or [role="main"] block
 */
function tryExtractFallbackMain(doc: Document, baseUrl: string, hostname: string): ExtractedArticle | null {
  const candidates = Array.from(doc.querySelectorAll('article, main, [role="main"]')).filter(
    (el): el is HTMLElement => el instanceof HTMLElement
  );
  if (candidates.length === 0) return null;

  let best = candidates[0];
  let bestLen = (best.textContent ?? '').trim().length;
  for (const el of candidates.slice(1)) {
    const len = (el.textContent ?? '').trim().length;
    if (len > bestLen) {
      best = el;
      bestLen = len;
    }
  }

  const cloned = best.cloneNode(true) as HTMLElement;
  stripInjectedTranslationNodes(cloned);
  cloned
    .querySelectorAll('nav, header, footer, aside, [role="navigation"], [role="complementary"], script, style')
    .forEach((el) => el.remove());

  const title =
    doc.querySelector('h1')?.textContent?.trim() ||
    getMetaContent(doc, ['meta[property="og:title"]', 'meta[name="twitter:title"]']) ||
    doc.title ||
    'Untitled';

  const { html, textLength } = sanitizeArticleHtml(cloned.innerHTML, baseUrl);
  if (textLength < 60) return null;

  return {
    title,
    siteName:
      getMetaContent(doc, ['meta[property="og:site_name"]']) ||
      hostname ||
      undefined,
    contentHtml: html,
    textLength,
    estimatedMinutes: estimateReadingMinutes(cloned.textContent ?? ''),
    url: baseUrl,
    extractorSource: 'fallback',
  };
}

export function extractArticleForReader(doc: Document = document, pageUrl?: string): ExtractedArticle | null {
  const baseUrl =
    pageUrl ||
    (doc === document && typeof window !== 'undefined' ? window.location?.href : undefined) ||
    doc.location?.href ||
    doc.baseURI ||
    'https://localhost/';
  let hostname = '';
  try {
    hostname = new URL(baseUrl).hostname;
  } catch {
    hostname = doc.location?.hostname || '';
  }

  // Layer 1: Site-specific SPA adapters
  const xArticle = tryExtractXArticle(doc, baseUrl, hostname);
  if (xArticle) return xArticle;

  const wechatArticle = tryExtractWeChatArticle(doc, baseUrl);
  if (wechatArticle) return wechatArticle;

  const githubArticle = tryExtractGitHubMarkdown(doc, baseUrl, hostname);
  if (githubArticle) return githubArticle;

  const plainTextArticle = tryExtractPlainTextDocument(doc, baseUrl, hostname);
  if (plainTextArticle) return plainTextArticle;

  // Layer 2: Mozilla Readability
  try {
    const clonedDoc = doc.cloneNode(true) as Document;
    stripInjectedTranslationNodes(clonedDoc);

    if (clonedDoc.head && !clonedDoc.head.querySelector('base')) {
      const baseEl = clonedDoc.createElement('base');
      baseEl.setAttribute('href', baseUrl);
      clonedDoc.head.prepend(baseEl);
    }

    // Promote lazy-loaded images before Readability parses them
    clonedDoc.querySelectorAll('img').forEach((img) => {
      const lazy =
        img.getAttribute('data-src') ||
        img.getAttribute('data-original') ||
        img.getAttribute('data-lazy-src');
      if (lazy && isPlaceholderImageSrc(img.getAttribute('src'))) {
        img.setAttribute('src', lazy);
      }
    });

    const parsed = new Readability(clonedDoc, { charThreshold: 120 }).parse();
    if (parsed && parsed.content) {
      const { html, textLength } = sanitizeArticleHtml(parsed.content, baseUrl);
      if (textLength >= 80) {
        return {
          title: parsed.title?.trim() || doc.title || 'Untitled',
          byline: parsed.byline?.trim() || undefined,
          siteName:
            parsed.siteName?.trim() ||
            getMetaContent(doc, ['meta[property="og:site_name"]']) ||
            hostname ||
            undefined,
          publishedTime:
            parsed.publishedTime?.trim() ||
            getMetaContent(doc, ['meta[property="article:published_time"]']) ||
            undefined,
          excerpt: parsed.excerpt?.trim() || undefined,
          contentHtml: html,
          textLength,
          estimatedMinutes: estimateReadingMinutes(parsed.textContent ?? ''),
          url: baseUrl,
          extractorSource: 'readability',
        };
      }
    }
  } catch {
    // Fall through to Layer 3 fallback
  }

  // Layer 3: Fallback <article>/<main> extraction
  return tryExtractFallbackMain(doc, baseUrl, hostname);
}
