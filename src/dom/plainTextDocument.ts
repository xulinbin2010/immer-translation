import { getPageDisplayLabel, isMarkdownPath, isPlainTextPath } from '../utils/urlPolicy';

const PLAIN_TEXT_CONTENT_TYPE_RE = /^text\/(plain|markdown|x-markdown)\b/i;

const IGNORED_BODY_CHILD_SELECTOR = [
  'script',
  'style',
  'link',
  'meta',
  'noscript',
  'immer-translate-ui',
  'immer-translate-reader',
  '[data-it-ui]',
  '[data-it-reader]',
  '[data-it-plain-view]',
  '.line-gutter-backdrop',
  '.json-formatter-container',
].join(',');

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeMarkdownUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:')
  ) {
    return false;
  }
  return true;
}

function renderInlineMarkdown(raw: string): string {
  const tokens: string[] = [];
  const stash = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000ITTOK${idx}\u0000`;
  };

  // 1. Protect inline code spans (supports single or multi-backtick fences)
  let work = raw.replace(/(`+)([^`]+?)\1/g, (_m, _ticks: string, code: string) =>
    stash(`<code>${escapeHtml(code.trim())}</code>`)
  );

  // 2. Escape remaining raw HTML so arbitrary <script> or HTML tags are inert text
  work = escapeHtml(work);

  // 3. Images: ![alt](url)
  work = work.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (full, alt: string, url: string, title?: string) => {
      if (!isSafeMarkdownUrl(url)) return full;
      const titleAttr = title ? ` title="${title}"` : '';
      return stash(`<img src="${url}" alt="${alt}"${titleAttr} />`);
    }
  );

  // 4. Links: [label](url)
  work = work.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (full, label: string, url: string, title?: string) => {
      if (!isSafeMarkdownUrl(url)) return full;
      const titleAttr = title ? ` title="${title}"` : '';
      const formattedLabel = applyBasicEmphasis(label);
      return stash(
        `<a href="${url}" target="_blank" rel="noopener noreferrer"${titleAttr}>${formattedLabel}</a>`
      );
    }
  );

  // 5. Bold / Strikethrough / Italic
  work = applyBasicEmphasis(work);

  // 6. Restore stashed HTML tokens
  return work.replace(/\u0000ITTOK(\d+)\u0000/g, (_m, idxStr: string) => tokens[Number(idxStr)] ?? '');
}

function applyBasicEmphasis(escapedText: string): string {
  let out = escapedText;
  // Bold **text**
  out = out.replace(/\*\*([^\s*](?:.*?[^\s*])?)\*\*/g, '<strong>$1</strong>');
  // Bold __text__ (avoid matching inside identifiers)
  out = out.replace(/(^|[^\w])__([^\s_](?:.*?[^\s_])?)__(?=[^\w]|$)/g, '$1<strong>$2</strong>');
  // Strikethrough ~~text~~
  out = out.replace(/~~([^\s~](?:.*?[^\s~])?)~~/g, '<del>$1</del>');
  // Italic *text*
  out = out.replace(/(^|[^*])\*([^\s*](?:[^*]*?[^\s*])?)\*(?!\*)/g, '$1<em>$2</em>');
  // Italic _text_ (avoid matching snake_case identifiers)
  out = out.replace(/(^|[^\w])_([^\s_](?:[^_]*?[^\s_])?)_(?=[^\w]|$)/g, '$1<em>$2</em>');
  return out;
}

function isTableSeparatorLine(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line) ||
    /^\s*\|\s*:?-{3,}:?\s*\|\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isBlockStarter(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (!line || !line.trim()) return true;
  if (/^ {0,3}(`{3,}|~{3,})/.test(line)) return true;
  if (/^ {0,3}#{1,6}\s+\S/.test(line)) return true;
  if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true;
  if (/^ {0,3}>\s?/.test(line)) return true;
  if (/^ {0,3}[-*+]\s+/.test(line)) return true;
  if (/^ {0,3}\d+[.)]\s+/.test(line)) return true;
  if (line.includes('|') && idx + 1 < lines.length && isTableSeparatorLine(lines[idx + 1])) {
    return true;
  }
  return false;
}

export function isLikelyMarkdown(rawText: string, url?: string): boolean {
  if (isMarkdownPath(url)) return true;
  let signals = 0;
  if (/^ {0,3}#{1,6}\s+\S/m.test(rawText)) signals += 2;
  if (/^ {0,3}(`{3,}|~{3,})/m.test(rawText)) signals += 2;
  if (/\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(rawText)) signals += 1;
  if (/^ {0,3}[-*+]\s+\S/m.test(rawText)) signals += 1;
  if (/^ {0,3}>\s+\S/m.test(rawText)) signals += 1;
  if (/\*\*[^*\n]+\*\*/.test(rawText)) signals += 1;
  return signals >= 2;
}

export function parseMarkdownToSafeHtml(rawText: string): string {
  const normalized = rawText.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const out: string[] = [];
  let i = 0;

  // Optional YAML frontmatter at top of file
  if (lines[0]?.trim() === '---') {
    let endIdx = -1;
    for (let j = 1; j < Math.min(lines.length, 80); j++) {
      if (lines[j].trim() === '---' || lines[j].trim() === '...') {
        endIdx = j;
        break;
      }
    }
    if (endIdx > 0) {
      const fm = lines.slice(0, endIdx + 1).join('\n');
      out.push(`<pre><code>${escapeHtml(fm)}</code></pre>`);
      i = endIdx + 1;
    }
  }

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // ATX heading
    const headingMatch = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      out.push('<hr />');
      i++;
      continue;
    }

    // Blockquote
    if (/^ {0,3}>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^ {0,3}>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^ {0,3}>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${parseMarkdownToSafeHtml(quoteLines.join('\n'))}</blockquote>`);
      continue;
    }

    // GFM Pipe Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers
        .map((h) => `<th>${renderInlineMarkdown(h)}</th>`)
        .join('')}</tr></thead>`;
      const tbody =
        rows.length > 0
          ? `<tbody>${rows
              .map(
                (r) =>
                  `<tr>${headers
                    .map((_, colIdx) => `<td>${renderInlineMarkdown(r[colIdx] ?? '')}</td>`)
                    .join('')}</tr>`
              )
              .join('')}</tbody>`
          : '';
      out.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    // Unordered list
    if (/^ {0,3}[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^ {0,3}[-*+]\s+/.test(lines[i])) {
        const parts = [lines[i].replace(/^ {0,3}[-*+]\s+/, '')];
        i++;
        while (
          i < lines.length &&
          lines[i].trim() &&
          /^ {2,}\S/.test(lines[i]) &&
          !/^ {0,3}[-*+]\s+/.test(lines[i]) &&
          !/^ {0,3}\d+[.)]\s+/.test(lines[i])
        ) {
          parts.push(lines[i].trim());
          i++;
        }
        items.push(`<li>${renderInlineMarkdown(parts.join(' '))}</li>`);
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^ {0,3}\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^ {0,3}\d+[.)]\s+/.test(lines[i])) {
        const parts = [lines[i].replace(/^ {0,3}\d+[.)]\s+/, '')];
        i++;
        while (
          i < lines.length &&
          lines[i].trim() &&
          /^ {2,}\S/.test(lines[i]) &&
          !/^ {0,3}[-*+]\s+/.test(lines[i]) &&
          !/^ {0,3}\d+[.)]\s+/.test(lines[i])
        ) {
          parts.push(lines[i].trim());
          i++;
        }
        items.push(`<li>${renderInlineMarkdown(parts.join(' '))}</li>`);
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph: collect consecutive regular lines
    const paraLines: string[] = [line];
    i++;
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i]);
      i++;
    }
    const paraHtml = paraLines
      .map((l, idx) => {
        const hasHardBreak = idx < paraLines.length - 1 && (/\s{2,}$/.test(l) || /\\$/.test(l));
        const cleaned = hasHardBreak ? l.replace(/(\s{2,}|\\)$/, '') : l.trim();
        return renderInlineMarkdown(cleaned) + (hasHardBreak ? '<br />' : idx < paraLines.length - 1 ? ' ' : '');
      })
      .join('');
    out.push(`<p>${paraHtml}</p>`);
  }

  return out.join('\n');
}

export function parsePlainTextToSafeHtml(rawText: string): string {
  const normalized = rawText.replace(/\r\n?/g, '\n');
  const blocks = normalized
    .split(/\n[ \t]*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('\n');
}

export interface RenderedPlainTextDoc {
  html: string;
  isMarkdown: boolean;
  title?: string;
}

export function renderPlainTextDocumentHtml(rawText: string, url?: string): RenderedPlainTextDoc {
  const isMarkdown = isLikelyMarkdown(rawText, url);
  const html = isMarkdown ? parseMarkdownToSafeHtml(rawText) : parsePlainTextToSafeHtml(rawText);

  let title: string | undefined;
  if (isMarkdown) {
    const h1Match = rawText.match(/^ {0,3}#\s+(.+?)\s*#*\s*$/m);
    if (h1Match) {
      title = h1Match[1].trim();
    }
  }
  if (!title && url) {
    const label = getPageDisplayLabel(url);
    if (label) title = label;
  }

  return { html, isMarkdown, title };
}

export function findPlainTextSourcePre(doc: Document = document, pageUrl?: string): HTMLPreElement | null {
  if (!doc.body) return null;

  const existingSource = doc.body.querySelector<HTMLPreElement>('pre[data-it-plain-source="1"]');
  if (existingSource) return existingSource;

  const contentChildren = Array.from(doc.body.children).filter(
    (el) => !el.matches(IGNORED_BODY_CHILD_SELECTOR)
  );
  if (contentChildren.length !== 1) return null;

  const soleChild = contentChildren[0];
  if (soleChild.tagName.toUpperCase() !== 'PRE') return null;
  if (soleChild.children.length > 0) return null;
  if (!(soleChild.textContent ?? '').trim()) return null;

  const contentType = doc.contentType || '';
  const url =
    pageUrl ||
    (doc === document && typeof window !== 'undefined' ? window.location?.href : undefined) ||
    doc.location?.href ||
    '';

  if (PLAIN_TEXT_CONTENT_TYPE_RE.test(contentType) || isPlainTextPath(url)) {
    return soleChild as HTMLPreElement;
  }

  return null;
}

export function mountPlainTextViewIfNeeded(doc: Document = document): HTMLElement | null {
  if (!doc.body) return null;
  const existingView = doc.body.querySelector<HTMLElement>('[data-it-plain-view="1"]');
  if (existingView) return existingView;

  const pre = findPlainTextSourcePre(doc);
  if (!pre) return null;

  const rawText = pre.textContent ?? '';
  if (!rawText.trim()) return null;

  const url =
    (doc === document && typeof window !== 'undefined' ? window.location?.href : undefined) ||
    doc.location?.href;
  const { html, isMarkdown } = renderPlainTextDocumentHtml(rawText, url);

  pre.setAttribute('data-it-orig-display', pre.style.display || '');
  pre.setAttribute('data-it-plain-source', '1');
  pre.style.display = 'none';

  const article = doc.createElement('article');
  article.setAttribute('data-it-plain-view', '1');
  article.className = isMarkdown ? 'it-plain-doc it-plain-doc-md' : 'it-plain-doc it-plain-doc-txt';
  article.innerHTML = html;

  pre.insertAdjacentElement('afterend', article);
  return article;
}

export function unmountPlainTextViewIfNeeded(doc: Document = document): void {
  if (!doc.body) return;
  doc.body.querySelectorAll('[data-it-plain-view="1"]').forEach((el) => el.remove());
  doc.body.querySelectorAll<HTMLElement>('pre[data-it-plain-source="1"]').forEach((pre) => {
    const origDisplay = pre.getAttribute('data-it-orig-display') ?? '';
    pre.style.display = origDisplay;
    pre.removeAttribute('data-it-orig-display');
    pre.removeAttribute('data-it-plain-source');
  });
}
