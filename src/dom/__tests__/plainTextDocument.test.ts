import { describe, expect, it } from 'vitest';
import { extractTranslatableBlocks } from '../extractor';
import {
  findPlainTextSourcePre,
  mountPlainTextViewIfNeeded,
  parseMarkdownToSafeHtml,
  unmountPlainTextViewIfNeeded,
} from '../plainTextDocument';

function setMockLocation(url: string): () => void {
  const original = window.location;
  const parsed = new URL(url);
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      ...original,
      href: parsed.href,
      hostname: parsed.hostname,
      pathname: parsed.pathname,
      origin: parsed.origin,
      protocol: parsed.protocol,
    },
  });
  return () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: original,
    });
  };
}

describe('plainTextDocument', () => {
  it('parses Markdown headings, lists, blockquotes, tables, inline code, links, and fenced code safely', () => {
    const md = [
      '# ImmerTranslate Guide',
      '',
      'Use `mountPlainTextViewIfNeeded` with **bold** and [docs](https://example.com/docs).',
      'Malicious <script>alert(1)</script> and [bad](javascript:alert(1)) must stay inert.',
      '',
      '- First item in English',
      '- Second item with `snake_case_var`',
      '',
      '> Quoted paragraph inside markdown.',
      '',
      '| Feature | Status |',
      '| --- | --- |',
      '| Local Markdown | Ready |',
      '',
      '```ts',
      'const untranslated = "keep code intact";',
      '```',
    ].join('\n');

    const html = parseMarkdownToSafeHtml(md);
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('h1')?.textContent).toBe('ImmerTranslate Guide');
    expect(container.querySelector('p code')?.textContent).toBe('mountPlainTextViewIfNeeded');
    expect(container.querySelector('p strong')?.textContent).toBe('bold');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com/docs');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelector('blockquote p')?.textContent).toBe(
      'Quoted paragraph inside markdown.'
    );
    expect(container.querySelectorAll('table th')).toHaveLength(2);
    expect(container.querySelectorAll('table td')).toHaveLength(2);
    expect(container.querySelector('pre code')?.textContent).toContain('keep code intact');
  });

  it('mounts translatable blocks for local .md files, skips fenced code, and restores original <pre>', () => {
    const restoreLoc = setMockLocation('file:///Users/alice/notes/architecture.md');
    try {
      document.body.innerHTML = `<pre style="word-wrap: break-word; white-space: pre-wrap;"># Architecture Overview

This document explains how local markdown translation works cleanly.

\`\`\`bash
pnpm build
\`\`\`

- Preserves code blocks without translating them.
</pre><immer-translate-ui data-it-ui="1"></immer-translate-ui>`;

      const pre = findPlainTextSourcePre(document);
      expect(pre).not.toBeNull();

      const view = mountPlainTextViewIfNeeded(document);
      expect(view).not.toBeNull();
      expect(pre?.style.display).toBe('none');

      const blocks = extractTranslatableBlocks(document, 'zh-CN', [], 'smart');
      const texts = blocks.map((b) => b.serialized.text);

      expect(texts).toContain('Architecture Overview');
      expect(texts).toContain('This document explains how local markdown translation works cleanly.');
      expect(texts).toContain('Preserves code blocks without translating them.');
      expect(texts.some((t) => t.includes('pnpm build'))).toBe(false);

      unmountPlainTextViewIfNeeded(document);
      expect(document.querySelector('[data-it-plain-view="1"]')).toBeNull();
      expect(pre?.style.display).toBe('');
      expect(pre?.hasAttribute('data-it-plain-source')).toBe(false);
    } finally {
      restoreLoc();
    }
  });

  it('does not treat regular HTML pages with a <pre><code> snippet as plain-text documents', () => {
    const restoreLoc = setMockLocation('https://example.com/snippet.html');
    try {
      document.body.innerHTML = `<pre><code>const x = 1;</code></pre>`;
      expect(findPlainTextSourcePre(document)).toBeNull();
    } finally {
      restoreLoc();
    }
  });
});
