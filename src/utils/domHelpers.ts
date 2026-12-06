export function matchDomain(hostname: string, pattern: string): boolean {
  const host = hostname.trim().toLowerCase();
  const pat = pattern.trim().toLowerCase();
  if (!host || !pat) return false;
  if (pat.startsWith('*.')) {
    const base = pat.slice(2);
    return host === base || host.endsWith('.' + base);
  }
  return host === pat || host.endsWith('.' + pat);
}

export function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase() || 'text';
    return ['text', 'search', 'url', 'email', 'tel'].includes(type);
  }
  if (el.isContentEditable) return true;
  return Boolean(el.closest('[contenteditable="true"], [contenteditable=""], [role="textbox"]'));
}

export function extractContextSentence(selection: Selection | null): string {
  if (!selection || selection.rangeCount === 0) return '';
  const selectedText = selection.toString().trim();
  if (!selectedText) return '';

  const anchorNode = selection.anchorNode;
  const container =
    anchorNode instanceof HTMLElement
      ? anchorNode
      : anchorNode?.parentElement;
  const block = container?.closest('p, li, blockquote, h1, h2, h3, h4, td, div, article') ?? container;
  const fullText = (block?.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!fullText) return selectedText;
  if (fullText.length <= 280) return fullText;

  const idx = fullText.indexOf(selectedText);
  if (idx === -1) return fullText.slice(0, 280);

  const start = Math.max(0, fullText.lastIndexOf('.', idx) + 1);
  const nextPeriod = fullText.indexOf('.', idx + selectedText.length);
  const end = nextPeriod === -1 ? Math.min(fullText.length, idx + 200) : Math.min(fullText.length, nextPeriod + 1);
  return fullText.slice(start, end).trim() || fullText.slice(0, 280);
}
