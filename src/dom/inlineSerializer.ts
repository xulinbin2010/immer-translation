export interface SerializedParagraph {
  text: string;
  atomicNodes: Node[];
  inlineTemplates: HTMLElement[];
}

const ATOMIC_TAGS = new Set([
  'CODE',
  'KBD',
  'VAR',
  'SAMP',
  'MATH',
  'IMG',
  'SVG',
  'BR',
  'HR',
  'PRE',
  'MJX-CONTAINER',
]);

const ATOMIC_CLASS_SELECTOR = '.katex, .MathJax, .math, .MJX_Assistive_MathML';

const INLINE_FORMAT_TAGS = new Set(['A', 'STRONG', 'B', 'EM', 'I', 'MARK', 'U', 'S', 'SUB', 'SUP']);

const SAFE_ATTRS_BY_TAG: Record<string, Set<string>> = {
  A: new Set(['href', 'title', 'target', 'rel', 'class']),
  DEFAULT: new Set(['class', 'title']),
};

function isAtomicElement(el: Element): boolean {
  if (ATOMIC_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.matches(ATOMIC_CLASS_SELECTOR)) return true;
  if (el.getAttribute('translate') === 'no' || el.classList.contains('notranslate')) return true;
  return false;
}

function isSafeInlineHref(href: string): boolean {
  const trimmed = href.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('javascript:') || trimmed.startsWith('data:') || trimmed.startsWith('vbscript:')) {
    return false;
  }
  return true;
}

function createSafeShallowClone(el: Element): HTMLElement {
  const tag = el.tagName.toLowerCase();
  const clone = document.createElement(tag);
  const allowed = SAFE_ATTRS_BY_TAG[el.tagName.toUpperCase()] ?? SAFE_ATTRS_BY_TAG.DEFAULT;
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (!allowed.has(name)) continue;
    if (name === 'href' && !isSafeInlineHref(attr.value)) continue;
    clone.setAttribute(attr.name, attr.value);
  }
  if (tag === 'a' && clone.getAttribute('target') === '_blank') {
    clone.setAttribute('rel', 'noopener noreferrer');
  }
  return clone;
}

function isSimpleInlineElement(el: Element): boolean {
  if (!INLINE_FORMAT_TAGS.has(el.tagName.toUpperCase())) return false;
  // Treat complex inline elements (e.g. an <a> wrapping an <img> or nested <code>) carefully:
  // only wrap with [[i]]...[[/i]] if children are text or simple non-nested inline text
  for (const child of Array.from(el.children)) {
    if (isAtomicElement(child) || INLINE_FORMAT_TAGS.has(child.tagName.toUpperCase())) {
      return false;
    }
  }
  return true;
}

export function serializeElement(root: Element): SerializedParagraph {
  const atomicNodes: Node[] = [];
  const inlineTemplates: HTMLElement[] = [];
  const parts: string[] = [];

  function walk(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as Element;
    // Skip previously injected ImmerTranslate wrappers
    if (el.hasAttribute('data-it-wrapper')) return;

    if (isAtomicElement(el)) {
      const idx = atomicNodes.length;
      atomicNodes.push(el.cloneNode(true));
      parts.push(`{{${idx}}}`);
      return;
    }

    if (isSimpleInlineElement(el)) {
      const text = el.textContent ?? '';
      if (!text.trim()) {
        const idx = atomicNodes.length;
        atomicNodes.push(el.cloneNode(true));
        parts.push(`{{${idx}}}`);
        return;
      }
      const idx = inlineTemplates.length;
      inlineTemplates.push(createSafeShallowClone(el));
      parts.push(`[[${idx}]]${text}[[/${idx}]]`);
      return;
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  }

  for (const child of Array.from(root.childNodes)) {
    walk(child);
  }

  const normalized = parts
    .join('')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();

  return {
    text: normalized,
    atomicNodes,
    inlineTemplates,
  };
}

const TOKEN_RE = /(\{\{(\d+)\}\}|\[\[(\d+)\]\]|\[\[\/(\d+)\]\])/g;

/**
 * Safely rebuild translated text with preserved atomic nodes and inline formatting tags
 * into a DocumentFragment using ONLY createTextNode and cloned elements (never innerHTML).
 */
export function deserializeToFragment(
  translatedText: string,
  serialized: SerializedParagraph
): DocumentFragment {
  const frag = document.createDocumentFragment();
  const stack: Array<{ idx: number; container: HTMLElement }> = [];
  const usedAtomicIndices = new Set<number>();

  const currentTarget = (): Node =>
    stack.length > 0 ? stack[stack.length - 1].container : frag;

  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_RE.exec(translatedText)) !== null) {
    if (match.index > lastIndex) {
      currentTarget().appendChild(
        document.createTextNode(translatedText.slice(lastIndex, match.index))
      );
    }

    const fullToken = match[0];
    if (match[2] !== undefined) {
      // Atomic {{idx}}
      const idx = Number(match[2]);
      const node = serialized.atomicNodes[idx];
      if (node) {
        usedAtomicIndices.add(idx);
        currentTarget().appendChild(node.cloneNode(true));
      } else {
        currentTarget().appendChild(document.createTextNode(fullToken));
      }
    } else if (match[3] !== undefined) {
      // Opening [[idx]]
      const idx = Number(match[3]);
      const tpl = serialized.inlineTemplates[idx];
      if (tpl) {
        const clone = tpl.cloneNode(false) as HTMLElement;
        currentTarget().appendChild(clone);
        stack.push({ idx, container: clone });
      } else {
        currentTarget().appendChild(document.createTextNode(fullToken));
      }
    } else if (match[4] !== undefined) {
      // Closing [[/idx]]
      const idx = Number(match[4]);
      const stackPos = stack.findLastIndex((entry) => entry.idx === idx);
      if (stackPos !== -1) {
        stack.length = stackPos;
      } else {
        // Unmatched closing tag — ignore cleanly so raw [[/0]] doesn't pollute UI
      }
    }

    lastIndex = TOKEN_RE.lastIndex;
  }

  if (lastIndex < translatedText.length) {
    currentTarget().appendChild(
      document.createTextNode(translatedText.slice(lastIndex))
    );
  }

  // Fallback: if model accidentally dropped any non-whitespace atomic code/math nodes,
  // append missing code/math atoms gently at the end rather than silently losing technical symbols
  for (let i = 0; i < serialized.atomicNodes.length; i++) {
    if (usedAtomicIndices.has(i)) continue;
    const node = serialized.atomicNodes[i];
    if (node instanceof Element) {
      const tag = node.tagName.toUpperCase();
      if (tag === 'CODE' || tag === 'MATH' || node.matches(ATOMIC_CLASS_SELECTOR)) {
        frag.appendChild(document.createTextNode(' '));
        frag.appendChild(node.cloneNode(true));
      }
    }
  }

  return frag;
}
