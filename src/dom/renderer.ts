import type { DisplayMode, DisplaySettings, DisplayStyle } from '../types/config';
import { detectPageDarkBackground, resolveTranslationAppearance } from '../utils/colorUtils';
import { isContextInvalidatedError } from '../utils/runtimeSafe';
import { deserializeToFragment, type SerializedParagraph } from './inlineSerializer';

export interface RenderedBlockRef {
  host: HTMLElement;
  wrapper: HTMLElement;
  serialized: SerializedParagraph;
  inlineMode: boolean;
}

export interface DisplayVarsOptions {
  targetEl?: HTMLElement;
  forceDark?: boolean;
}

export function applyDisplaySettingsVars(
  settings: DisplaySettings,
  options?: DisplayVarsOptions
): void {
  const root = options?.targetEl ?? document.documentElement;
  const isDarkPage = options?.forceDark ?? detectPageDarkBackground(document);
  const resolved = resolveTranslationAppearance(settings, isDarkPage);
  root.style.setProperty('--it-text-color', resolved.textColor);
  root.style.setProperty('--it-accent-color', resolved.accentColor);
  root.style.setProperty('--it-font-family', resolved.fontFamilyCss);
  root.style.setProperty('--it-font-scale', String(settings.fontScale ?? 0.96));
  root.style.setProperty('--it-yt-trans-color', resolved.ytTransColor);
}

function getStyleClass(style: DisplayStyle): string {
  return `it-style-${style}`;
}

/**
 * Wrap original non-wrapper child nodes inside a lightweight span so "translated-only"
 * mode can hide originals cleanly via CSS without destroying React/Vue text nodes.
 */
function ensureOriginalSpanWrapped(host: HTMLElement): void {
  if (host.hasAttribute('data-it-wrapped-orig')) return;
  const children = Array.from(host.childNodes).filter(
    (node) => !(node instanceof Element && node.hasAttribute('data-it-wrapper'))
  );
  if (children.length === 0) return;

  const origSpan = document.createElement('span');
  origSpan.setAttribute('data-it-orig', '1');
  origSpan.className = 'it-orig-content';
  host.insertBefore(origSpan, children[0]);
  for (const node of children) {
    origSpan.appendChild(node);
  }
  host.setAttribute('data-it-wrapped-orig', '1');
}

function unwrapOriginalSpan(host: HTMLElement): void {
  const origSpan = host.querySelector(':scope > [data-it-orig="1"]');
  if (origSpan) {
    while (origSpan.firstChild) {
      host.insertBefore(origSpan.firstChild, origSpan);
    }
    origSpan.remove();
  }
  host.removeAttribute('data-it-wrapped-orig');
}

export function createLoadingPlaceholder(
  host: HTMLElement,
  serialized: SerializedParagraph,
  settings: DisplaySettings,
  inlineMode: boolean
): RenderedBlockRef {
  host.setAttribute('data-it-state', 'loading');

  // Remove any leftover wrapper first
  const existing = host.querySelector(':scope > [data-it-wrapper="1"]');
  if (existing) existing.remove();

  const wrapper = document.createElement(inlineMode ? 'span' : 'span');
  wrapper.setAttribute('data-it-wrapper', '1');
  wrapper.className = `it-trans-wrapper ${inlineMode ? 'it-inline' : 'it-block'} ${getStyleClass(settings.style)} it-loading`;

  const dots = document.createElement('span');
  dots.className = 'it-loading-dots';
  dots.textContent = '翻译中…';
  wrapper.appendChild(dots);

  host.appendChild(wrapper);

  return {
    host,
    wrapper,
    serialized,
    inlineMode,
  };
}

export function renderTranslationResult(
  ref: RenderedBlockRef,
  translatedText: string,
  settings: DisplaySettings
): void {
  const { host, wrapper, serialized, inlineMode } = ref;
  host.setAttribute('data-it-state', 'done');
  wrapper.className = `it-trans-wrapper ${inlineMode ? 'it-inline' : 'it-block'} ${getStyleClass(settings.style)}`;

  while (wrapper.firstChild) {
    wrapper.removeChild(wrapper.firstChild);
  }

  const fragment = deserializeToFragment(translatedText, serialized);
  wrapper.appendChild(fragment);

  if (settings.mode === 'translated-only') {
    ensureOriginalSpanWrapped(host);
    host.classList.add('it-only-translated');
  } else {
    host.classList.remove('it-only-translated');
  }
}

export function renderTranslationError(
  ref: RenderedBlockRef,
  message: string,
  onRetry: () => void
): void {
  const { host, wrapper, inlineMode } = ref;
  host.setAttribute('data-it-state', 'error');
  wrapper.className = `it-trans-wrapper ${inlineMode ? 'it-inline' : 'it-block'} it-error`;

  while (wrapper.firstChild) {
    wrapper.removeChild(wrapper.firstChild);
  }

  const isInvalidated = isContextInvalidatedError(message);

  const label = document.createElement('span');
  label.textContent = isInvalidated
    ? '扩展刚更新，请刷新页面 '
    : `翻译失败: ${message.slice(0, 60)} `;
  wrapper.appendChild(label);

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'it-retry-btn';
  retryBtn.textContent = isInvalidated ? '刷新页面' : '重试';
  retryBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isInvalidated) {
      window.location.reload();
      return;
    }
    onRetry();
  });
  wrapper.appendChild(retryBtn);
}

export function updateRenderedDisplaySettings(
  refs: Iterable<RenderedBlockRef>,
  settings: DisplaySettings,
  options?: DisplayVarsOptions
): void {
  applyDisplaySettingsVars(settings, options);
  for (const ref of refs) {
    const isError = ref.host.getAttribute('data-it-state') === 'error';
    const isLoading = ref.host.getAttribute('data-it-state') === 'loading';
    if (!isError && !isLoading) {
      ref.wrapper.className = `it-trans-wrapper ${ref.inlineMode ? 'it-inline' : 'it-block'} ${getStyleClass(settings.style)}`;
    }
    setHostDisplayMode(ref.host, settings.mode);
  }
}

export function setHostDisplayMode(host: HTMLElement, mode: DisplayMode): void {
  if (mode === 'translated-only') {
    ensureOriginalSpanWrapped(host);
    host.classList.add('it-only-translated');
  } else {
    host.classList.remove('it-only-translated');
    unwrapOriginalSpan(host);
  }
}

export function removeRenderedBlock(host: HTMLElement): void {
  host.classList.remove('it-only-translated');
  unwrapOriginalSpan(host);
  const wrappers = host.querySelectorAll(':scope > [data-it-wrapper="1"]');
  wrappers.forEach((w) => w.remove());
  host.removeAttribute('data-it-state');
}

export function restoreAllTranslations(root: ParentNode = document): void {
  root.querySelectorAll('[data-it-state]').forEach((el) => {
    if (el instanceof HTMLElement) {
      removeRenderedBlock(el);
    }
  });
  root.querySelectorAll('[data-it-wrapper="1"]').forEach((w) => w.remove());
}
