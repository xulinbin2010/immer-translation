import type { SiteRule } from '../types/config';
import { shouldSkipTranslation } from '../utils/langDetect';
import { serializeElement, type SerializedParagraph } from './inlineSerializer';
import { matchSiteRule } from './siteRules';

export interface ExtractedBlock {
  element: HTMLElement;
  serialized: SerializedParagraph;
  inlineMode: boolean;
}

const GLOBAL_EXCLUDE_SELECTOR = [
  'script',
  'style',
  'noscript',
  'nav',
  'header',
  'footer',
  'aside',
  'pre',
  'code',
  'textarea',
  'input',
  'select',
  'button',
  'svg',
  'math',
  'mjx-container',
  '.katex',
  '.MathJax',
  '[contenteditable="true"]',
  '[data-it-ignore]',
  '[data-it-wrapper]',
  '.it-trans-wrapper',
].join(',');

const GENERIC_BLOCK_SELECTOR = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'blockquote',
  'figcaption',
  'td',
  'th',
  'dt',
  'dd',
].join(',');

const INLINE_DISPLAY_TAGS = new Set(['A', 'SPAN']);

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  return true;
}

function hasExcludedAncestor(el: HTMLElement, extraExcludeSelector?: string): boolean {
  if (el.closest(GLOBAL_EXCLUDE_SELECTOR)) return true;
  if (extraExcludeSelector && el.closest(extraExcludeSelector)) return true;
  return false;
}

function hasBlockChild(el: HTMLElement): boolean {
  for (const child of Array.from(el.children)) {
    if (child.matches('p, div, ul, ol, blockquote, h1, h2, h3, h4, h5, h6, pre, table')) {
      return true;
    }
  }
  return false;
}

/**
 * Hacker News .commtext places the first paragraph directly as text nodes before <p> tags.
 * Wrap leading bare text/inline nodes into a span so each paragraph translates cleanly without duplicating <p> children.
 */
function normalizeBareLeadingTextIfNeeded(el: HTMLElement): HTMLElement {
  if (!el.classList.contains('commtext')) return el;
  if (el.querySelector(':scope > [data-it-hn-lead]')) {
    return el.querySelector(':scope > [data-it-hn-lead]') as HTMLElement;
  }

  const leadNodes: Node[] = [];
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as Element).tagName.toUpperCase();
      if (tag === 'P' || tag === 'DIV' || tag === 'PRE' || (child as Element).classList.contains('reply')) {
        break;
      }
    }
    leadNodes.push(child);
  }

  const leadText = leadNodes.map((n) => n.textContent ?? '').join('').trim();
  if (!leadText) return el;

  const span = document.createElement('span');
  span.setAttribute('data-it-hn-lead', '1');
  span.style.display = 'inline';
  el.insertBefore(span, leadNodes[0]);
  for (const node of leadNodes) {
    span.appendChild(node);
  }
  return span;
}

export function extractTranslatableBlocks(
  root: ParentNode,
  targetLang: string,
  customRules: SiteRule[]
): ExtractedBlock[] {
  const hostname = window.location.hostname;
  const matchedRule = matchSiteRule(hostname, customRules);
  const extraExclude = matchedRule?.excludeSelectors?.length
    ? matchedRule.excludeSelectors.join(',')
    : undefined;

  let candidates: HTMLElement[] = [];

  if (matchedRule && matchedRule.includeSelectors.length > 0) {
    const selector = matchedRule.includeSelectors.join(',');
    const found = root.querySelectorAll(selector);
    candidates = Array.from(found).filter((n): n is HTMLElement => n instanceof HTMLElement);
  } else {
    const scope =
      root instanceof Document
        ? root.querySelector('main, article, [role="main"]') ?? root.body
        : root;
    if (!scope) return [];
    const found = scope.querySelectorAll(GENERIC_BLOCK_SELECTOR);
    candidates = Array.from(found).filter((n): n is HTMLElement => n instanceof HTMLElement);
  }

  const results: ExtractedBlock[] = [];
  const chosenSet = new Set<HTMLElement>();

  for (let rawEl of candidates) {
    if (rawEl.getAttribute('data-it-state')) continue;
    if (hasExcludedAncestor(rawEl, extraExclude)) continue;
    if (!isElementVisible(rawEl)) continue;

    rawEl = normalizeBareLeadingTextIfNeeded(rawEl);
    if (rawEl.getAttribute('data-it-state')) continue;

    // Skip containers that wrap nested translatable blocks (e.g. an <li> containing <p> tags)
    if (
      !rawEl.matches('[data-testid="tweetText"]') &&
      !rawEl.hasAttribute('data-it-hn-lead') &&
      hasBlockChild(rawEl) &&
      rawEl.querySelector(GENERIC_BLOCK_SELECTOR)
    ) {
      continue;
    }

    // Prevent picking an element whose ancestor is already picked
    let ancestorPicked = false;
    let parent = rawEl.parentElement;
    while (parent) {
      if (chosenSet.has(parent)) {
        ancestorPicked = true;
        break;
      }
      parent = parent.parentElement;
    }
    if (ancestorPicked) continue;

    const serialized = serializeElement(rawEl);
    if (shouldSkipTranslation(serialized.text, targetLang)) continue;

    chosenSet.add(rawEl);
    const inlineMode = INLINE_DISPLAY_TAGS.has(rawEl.tagName.toUpperCase());
    results.push({
      element: rawEl,
      serialized,
      inlineMode,
    });
  }

  return results;
}

export function findNearestTranslatableBlock(
  target: Element | null,
  customRules: SiteRule[]
): HTMLElement | null {
  if (!target) return null;
  const hostname = window.location.hostname;
  const matchedRule = matchSiteRule(hostname, customRules);
  const extraExclude = matchedRule?.excludeSelectors?.length
    ? matchedRule.excludeSelectors.join(',')
    : undefined;

  const selector = matchedRule?.includeSelectors?.length
    ? matchedRule.includeSelectors.join(',')
    : GENERIC_BLOCK_SELECTOR;

  const candidate = target.closest(selector);
  if (!(candidate instanceof HTMLElement)) return null;
  if (hasExcludedAncestor(candidate, extraExclude)) return null;
  return candidate;
}
