import type { AppConfig } from '../types/config';
import type {
  BackgroundRequest,
  MessageResponse,
  TranslateInputResponse,
} from '../types/message';
import { isEditableElement } from '../utils/domHelpers';
import { formatRuntimeError, isExtensionContextValid } from '../utils/runtimeSafe';

export interface UndoToastRequest {
  message: string;
  actionLabel?: string;
  onUndo?: () => void;
}

export class InputTranslateController {
  private spaceTimes: number[] = [];
  private lastElement: HTMLElement | null = null;
  private isTranslating = false;

  constructor(
    private getConfig: () => AppConfig,
    private showToast: (req: UndoToastRequest) => void
  ) {}

  start(): void {
    document.addEventListener('keydown', this.onKeyDown, true);
  }

  dispose(): void {
    document.removeEventListener('keydown', this.onKeyDown, true);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const cfg = this.getConfig().interactions.inputTranslate;
    if (!cfg.enabled) return;

    if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) {
      if (e.key !== 'Shift') {
        this.spaceTimes = [];
      }
      return;
    }

    const activeEl = document.activeElement;
    if (!isEditableElement(activeEl) || !(activeEl instanceof HTMLElement)) {
      this.spaceTimes = [];
      return;
    }

    if (this.lastElement !== activeEl) {
      this.lastElement = activeEl;
      this.spaceTimes = [];
    }

    const now = Date.now();
    this.spaceTimes = this.spaceTimes.filter((t) => now - t < 650);
    this.spaceTimes.push(now);

    if (this.spaceTimes.length >= cfg.triggerCount && !this.isTranslating) {
      e.preventDefault();
      this.spaceTimes = [];
      void this.triggerTranslate(activeEl, cfg.targetLang);
    }
  };

  private readText(el: HTMLElement): string {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      return el.value;
    }
    return el.innerText || el.textContent || '';
  }

  private writeText(el: HTMLElement, newText: string): void {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(el, newText);
      } else {
        el.value = newText;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // Rich contenteditable (ChatGPT, X, GitHub, Slack)
    el.focus();
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
      const ok = document.execCommand('insertText', false, newText);
      if (!ok) {
        el.textContent = newText;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: newText }));
      }
    }
  }

  private async triggerTranslate(el: HTMLElement, targetLang: string): Promise<void> {
    const raw = this.readText(el);
    // Strip the trailing spaces typed while triggering
    const cleaned = raw.replace(/\s+$/, '');
    if (!cleaned.trim()) return;

    this.isTranslating = true;
    const prevOpacity = el.style.opacity;
    el.style.opacity = '0.72';

    try {
      if (!isExtensionContextValid()) {
        throw new Error('Extension context invalidated');
      }
      const req: BackgroundRequest = {
        type: 'TRANSLATE_INPUT',
        payload: {
          text: cleaned,
          targetLang,
        },
      };
      const resp = (await chrome.runtime.sendMessage(
        req
      )) as MessageResponse<TranslateInputResponse>;
      if (!resp?.ok) {
        throw new Error(resp?.error || '输入框翻译失败');
      }

      const translated = resp.data.text.trim();
      if (translated) {
        this.writeText(el, translated);
        this.showToast({
          message: '已翻译输入框文本',
          onUndo: () => {
            this.writeText(el, cleaned);
          },
        });
      }
    } catch (err) {
      this.showToast({ message: `翻译失败: ${formatRuntimeError(err)}` });
    } finally {
      el.style.opacity = prevOpacity;
      this.isTranslating = false;
    }
  }
}
