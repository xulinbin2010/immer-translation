import { findNearestTranslatableBlock } from '../dom/extractor';
import { serializeElement } from '../dom/inlineSerializer';
import {
  applyDisplaySettingsVars,
  createLoadingPlaceholder,
  removeRenderedBlock,
  renderTranslationError,
  renderTranslationResult,
} from '../dom/renderer';
import type { AppConfig, ModifierKey } from '../types/config';
import type {
  BackgroundRequest,
  MessageResponse,
  TranslateBatchResponse,
} from '../types/message';
import { shouldSkipTranslation } from '../utils/langDetect';
import { formatRuntimeError, isExtensionContextValid } from '../utils/runtimeSafe';

export class HoverTranslateController {
  private highlightedEl: HTMLElement | null = null;
  private dwellTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTriggeredEl: HTMLElement | null = null;
  private isModifierHeld = false;

  constructor(private getConfig: () => AppConfig) {}

  start(): void {
    window.addEventListener('keydown', this.onKeyChange, true);
    window.addEventListener('keyup', this.onKeyChange, true);
    window.addEventListener('mousemove', this.onMouseMove, true);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyChange, true);
    window.removeEventListener('keyup', this.onKeyChange, true);
    window.removeEventListener('mousemove', this.onMouseMove, true);
    window.removeEventListener('blur', this.onBlur);
    this.clearHighlight();
    if (this.dwellTimer) clearTimeout(this.dwellTimer);
  }

  private matchesModifier(e: KeyboardEvent | MouseEvent, key: ModifierKey): boolean {
    if (key === 'None') return false;
    if (key === 'Alt') return e.altKey;
    if (key === 'Shift') return e.shiftKey;
    if (key === 'Control') return e.ctrlKey;
    if (key === 'Meta') return e.metaKey;
    return false;
  }

  private onBlur = (): void => {
    this.isModifierHeld = false;
    this.clearHighlight();
    if (this.dwellTimer) {
      clearTimeout(this.dwellTimer);
      this.dwellTimer = null;
    }
  };

  private onKeyChange = (e: KeyboardEvent): void => {
    const cfg = this.getConfig().interactions.hoverTranslate;
    if (!cfg.enabled || cfg.modifierKey === 'None') {
      this.isModifierHeld = false;
      this.clearHighlight();
      return;
    }
    const held = this.matchesModifier(e, cfg.modifierKey);
    if (!held && this.isModifierHeld) {
      this.clearHighlight();
      if (this.dwellTimer) {
        clearTimeout(this.dwellTimer);
        this.dwellTimer = null;
      }
      this.lastTriggeredEl = null;
    }
    this.isModifierHeld = held;
  };

  private onMouseMove = (e: MouseEvent): void => {
    const cfg = this.getConfig();
    if (!cfg.interactions.hoverTranslate.enabled) return;
    if (cfg.interactions.hoverTranslate.modifierKey === 'None') return;
    if (!this.matchesModifier(e, cfg.interactions.hoverTranslate.modifierKey)) {
      this.clearHighlight();
      return;
    }

    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('[data-it-ui]')) {
      this.clearHighlight();
      return;
    }

    const block = findNearestTranslatableBlock(target, cfg.domainRules.customSiteRules);
    if (!block) {
      this.clearHighlight();
      return;
    }

    if (this.highlightedEl !== block) {
      this.clearHighlight();
      this.highlightedEl = block;
      block.classList.add('it-hover-highlight');

      if (this.dwellTimer) clearTimeout(this.dwellTimer);
      this.dwellTimer = setTimeout(() => {
        this.dwellTimer = null;
        if (this.highlightedEl === block && block !== this.lastTriggeredEl) {
          this.lastTriggeredEl = block;
          void this.toggleSingleBlock(block);
        }
      }, 160);
    }
  };

  private clearHighlight(): void {
    if (this.highlightedEl) {
      this.highlightedEl.classList.remove('it-hover-highlight');
      this.highlightedEl = null;
    }
  }

  private async toggleSingleBlock(el: HTMLElement): Promise<void> {
    if (el.getAttribute('data-it-state') === 'done') {
      removeRenderedBlock(el);
      return;
    }
    if (el.getAttribute('data-it-state') === 'loading') return;

    const cfg = this.getConfig();
    const serialized = serializeElement(el);
    if (shouldSkipTranslation(serialized.text, cfg.targetLang)) return;

    applyDisplaySettingsVars(cfg.display);
    const inlineMode = el.tagName.toUpperCase() === 'A' || el.tagName.toUpperCase() === 'SPAN';
    const ref = createLoadingPlaceholder(el, serialized, cfg.display, inlineMode);

    try {
      if (!isExtensionContextValid()) {
        throw new Error('Extension context invalidated');
      }
      const req: BackgroundRequest = {
        type: 'TRANSLATE_BATCH',
        payload: {
          items: [{ id: 0, text: serialized.text }],
          pageContext: { title: document.title, url: window.location.href },
          targetLang: cfg.targetLang,
          sourceLang: cfg.sourceLang,
        },
      };
      const resp = (await chrome.runtime.sendMessage(
        req
      )) as MessageResponse<TranslateBatchResponse>;
      if (!resp?.ok) {
        throw new Error(resp?.error || 'Translation failed');
      }
      const translated = resp.data.results[0]?.text ?? '';
      renderTranslationResult(ref, translated, cfg.display);
    } catch (err) {
      const msg = formatRuntimeError(err);
      renderTranslationError(ref, msg, () => {
        void this.toggleSingleBlock(el);
      });
    }
  }
}
