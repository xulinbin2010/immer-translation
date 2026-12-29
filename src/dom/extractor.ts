import type { SiteRule, TranslationScope } from '../types/config';
import { shouldSkipTranslation } from '../utils/langDetect';
import { serializeElement, type SerializedParagraph } from './inlineSerializer';
import { matchSiteRule } from './siteRules';

export interface ExtractedBlock {
  element: HTMLElement;
  serialized: SerializedParagraph;
  inlineMode: boolean;
}

const HARD_EXCLUDE_SELECTOR = [
  'script',
  'style',
  'noscript',
  'pre',
  'code',
  'textarea',
  'input',
  'select',
  'svg',
  'math',
  'mjx-container',
  '.katex',
  '.MathJax',
  '[contenteditable="true"]',
  '[data-it-ignore]',
  '[data-it-wrapper]',
  '.it-trans-wrapper',
  '[translate="no"]',
  '.notranslate',
].join(',');

const SMART_ONLY_EXCLUDE_SELECTOR = ['nav', 'header', 'footer', 'aside', 'button'].join(',');

const SEMANTIC_BLOCK_SELECTOR = [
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

const FULL_EXTRA_SELECTOR = [
  SEMANTIC_BLOCK_SELECTOR,
  'label',
  'summary',
  'caption',
  'button',
  'a',
  'div',
  'span',
].join(',');

const INLINE_DISPLAY_TAGS = new Set(['A', 'SPAN', 'BUTTON', 'LABEL', 'SUMMARY']);

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  return true;
}

function hasExcludedAncestor(
  el: HTMLElement,
  scope: TranslationScope,
  extraExcludeSelector?: string
): boolean {
  if (el.closest(HARD_EXCLUDE_SELECTOR)) return true;
  if (scope === 'smart' && el.closest(SMART_ONLY_EXCLUDE_SELECTOR)) return true;
  if (extraExcludeSelector && el.closest(extraExcludeSelector)) return true;
  return false;
}

function hasBlockChild(el: HTMLElement): boolean {
  for (const child of Array.from(el.children)) {
    if (
      child.matches(
        'p, div, ul, ol, blockquote, h1, h2, h3, h4, h5, h6, pre, table, section, article, nav, aside, header, footer'
      )
    ) {
      return true;
    }
  }
  return false;
}

const INLINE_WRAPPER_BLOCKED_DESCENDANTS =
  'p, div, ul, ol, li, blockquote, h1, h2, h3, h4, h5, h6, pre, table, section, article, nav, aside, header, footer, form, button, input, textarea, select';

function hasDirectMeaningfulText(el: HTMLElement): boolean {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Rich-text editors (Draft.js, Lexical, Slate, X Articles) often render paragraphs as
 * leaf <div> blocks whose text lives inside nested <span> elements instead of direct text nodes.
 */
function hasWrappedInlineText(el: HTMLElement): boolean {
  if (el.children.length === 0) return false;
  if (el.querySelector(INLINE_WRAPPER_BLOCKED_DESCENDANTS)) return false;
  if (!el.querySelector('span')) return false;
  return (el.textContent ?? '').trim().length > 0;
}

/**
 * Hacker News .commtext places the first paragraph directly as text nodes before <p> tags.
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

function collectLeafCardDivs(container: ParentNode): HTMLElement[] {
  const divs = container.querySelectorAll('div');
  const picked: HTMLElement[] = [];
  for (const node of Array.from(divs)) {
    if (!(node instanceof HTMLElement)) continue;
    if (hasBlockChild(node)) continue;
    if (!hasDirectMeaningfulText(node) && !hasWrappedInlineText(node)) continue;
    const text = (node.textContent ?? '').trim();
    if (text.length >= 12) {
      picked.push(node);
    }
  }
  return picked;
}

export interface ExtractOptions {
  ignoreSiteRules?: boolean;
}

export function extractTranslatableBlocks(
  root: ParentNode,
  targetLang: string,
  customRules: SiteRule[],
  scope: TranslationScope = 'smart',
  options?: ExtractOptions
): ExtractedBlock[] {
  const hostname = window.location.hostname;
  const matchedRule = options?.ignoreSiteRules ? null : matchSiteRule(hostname, customRules);
  const extraExclude = matchedRule?.excludeSelectors?.length
    ? matchedRule.excludeSelectors.join(',')
    : undefined;

  let candidates: HTMLElement[] = [];

  if (scope === 'full') {
    const bodyScope = root instanceof Document ? root.body : root;
    if (!bodyScope) return [];
    const found = bodyScope.querySelectorAll(FULL_EXTRA_SELECTOR);
    candidates = Array.from(found).filter((n): n is HTMLElement => n instanceof HTMLElement);
  } else if (matchedRule && matchedRule.includeSelectors.length > 0) {
    const selector = matchedRule.includeSelectors.join(',');
    const found = root.querySelectorAll(selector);
    candidates = Array.from(found).filter((n): n is HTMLElement => n instanceof HTMLElement);
    const mainScope =
      root instanceof Document
        ? root.querySelector('main, article, [role="main"]')
        : null;
    if (mainScope) {
      candidates.push(...collectLeafCardDivs(mainScope));
    }
  } else {
    const mainScope =
      root instanceof Document
        ? root.querySelector('main, article, [role="main"]') ?? root.body
        : root;
    if (!mainScope) return [];
    const found = mainScope.querySelectorAll(SEMANTIC_BLOCK_SELECTOR);
    candidates = Array.from(found).filter((n): n is HTMLElement => n instanceof HTMLElement);
    candidates.push(...collectLeafCardDivs(mainScope));
  }

  const results: ExtractedBlock[] = [];
  const chosenSet = new Set<HTMLElement>();

  for (let rawEl of candidates) {
    if (rawEl.getAttribute('data-it-state')) continue;
    if (hasExcludedAncestor(rawEl, scope, extraExclude)) continue;
    if (!isElementVisible(rawEl)) continue;

    rawEl = normalizeBareLeadingTextIfNeeded(rawEl);
    if (rawEl.getAttribute('data-it-state')) continue;

    const tagUpper = rawEl.tagName.toUpperCase();

    // In full-page mode, only translate div/span/a/button if they directly own text (or a leaf div wrapping span text) and don't wrap block children
    if (scope === 'full' && (tagUpper === 'DIV' || tagUpper === 'SPAN' || tagUpper === 'A' || tagUpper === 'BUTTON')) {
      if (hasBlockChild(rawEl)) continue;
      if (!hasDirectMeaningfulText(rawEl) && !(tagUpper === 'DIV' && hasWrappedInlineText(rawEl))) {
        continue;
      }
      // Avoid picking a small <span> inside an <p>/<li>/<a>/<div> that will also be picked or already picked
      if (tagUpper === 'SPAN' && rawEl.closest('p, h1, h2, h3, h4, h5, h6, li, a, button, td, th')) {
        continue;
      }
      if (tagUpper === 'A' && rawEl.closest('p, h1, h2, h3, h4, h5, h6, blockquote, figcaption, td, th')) {
        continue;
      }
    }

    // Skip containers that wrap nested translatable blocks (e.g. an <li> containing <p> tags)
    if (
      !rawEl.matches('[data-testid="tweetText"]') &&
      !rawEl.hasAttribute('data-it-hn-lead') &&
      hasBlockChild(rawEl) &&
      rawEl.querySelector(SEMANTIC_BLOCK_SELECTOR)
    ) {
      continue;
    }

    // Prevent picking an element whose ancestor is already picked or already translated
    let ancestorPicked = false;
    let parent = rawEl.parentElement;
    while (parent) {
      if (chosenSet.has(parent) || parent.hasAttribute('data-it-state')) {
        ancestorPicked = true;
        break;
      }
      parent = parent.parentElement;
    }
    if (ancestorPicked) continue;

    const serialized = serializeElement(rawEl);
    if (shouldSkipTranslation(serialized.text, targetLang)) continue;

    chosenSet.add(rawEl);
    const inCompactNav = Boolean(rawEl.closest('nav, header, footer, aside')) && serialized.text.length <= 42;
    const inlineMode = INLINE_DISPLAY_TAGS.has(tagUpper) || inCompactNav;
    results.push({
      element: rawEl,
      serialized,
      inlineMode,
    });
  }

  return results;
}
