import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '../../types/config';
import { ReaderModeController } from '../readerMode';

class ImmediateIntersectionObserver {
  private callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element): void {
    this.callback(
      [{ target, isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    );
  }
  unobserve(): void {}
  disconnect(): void {}
}

describe('ReaderModeController', () => {
  const originalIO = globalThis.IntersectionObserver;
  const originalChrome = (globalThis as { chrome?: unknown }).chrome;
  let controller: ReaderModeController | null = null;
  let config: AppConfig;

  beforeEach(() => {
    vi.useFakeTimers();
    config = structuredClone(DEFAULT_CONFIG);
    globalThis.IntersectionObserver =
      ImmediateIntersectionObserver as unknown as typeof IntersectionObserver;

    (globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        id: 'test-ext-id',
        sendMessage: vi.fn(async (req: { type: string; payload?: { items?: Array<{ id: number; text: string }> } }) => {
          if (req.type === 'TRANSLATE_BATCH') {
            return {
              ok: true,
              data: {
                results: (req.payload?.items ?? []).map((item) => ({
                  id: item.id,
                  text: `【译】${item.text}`,
                  cached: false,
                })),
                cacheHits: 0,
              },
            };
          }
          return { ok: true, data: {} };
        }),
      },
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => {}),
        },
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
      },
    };

    document.title = 'Sample Technical Essay';
    document.body.innerHTML = `
      <main>
        <article>
          <h1>Sample Technical Essay</h1>
          <p id="host-para" data-it-state="done">
            This first paragraph explains how isolated reader mode keeps host page state completely intact while rendering clean bilingual typography.
            <span data-it-wrapper="1">宿主页面原有译文</span>
          </p>
          <p>
            The second paragraph provides enough length for Mozilla Readability to confidently extract the article content for bilingual reading.
          </p>
        </article>
      </main>
    `;
  });

  afterEach(() => {
    controller?.dispose();
    controller = null;
    document.body.innerHTML = '';
    document.querySelectorAll('immer-translate-reader').forEach((el) => el.remove());
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    globalThis.IntersectionObserver = originalIO;
    (globalThis as { chrome?: unknown }).chrome = originalChrome;
    vi.useRealTimers();
  });

  it('opens Shadow DOM reader, auto-translates, supports 3-state view switching, and restores host state cleanly on Esc', async () => {
    let selectionOpen = true;
    controller = new ReaderModeController({
      getConfig: () => config,
      hasOpenSelectionPopup: () => selectionOpen,
    });

    await act(async () => {
      expect(controller!.open()).toBe(true);
    });

    const host = document.querySelector('immer-translate-reader');
    expect(host).not.toBeNull();
    expect(document.documentElement.style.overflow).toBe('hidden');

    // Flush BatchScheduler debounce (120ms) and async transport
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    const shadow = host!.shadowRoot!;
    const wrappers = shadow.querySelectorAll('.it-trans-wrapper');
    expect(wrappers.length).toBeGreaterThanOrEqual(2);
    expect(shadow.textContent).toContain('【译】');

    // Switch to "仅译文"
    const buttons = Array.from(shadow.querySelectorAll('button'));
    const translatedOnlyBtn = buttons.find((b) => b.textContent?.trim() === '仅译文');
    expect(translatedOnlyBtn).toBeDefined();
    await act(async () => {
      translatedOnlyBtn!.click();
    });
    expect(shadow.querySelectorAll('.it-only-translated').length).toBeGreaterThan(0);

    // Switch to "原文"
    const originalBtn = buttons.find((b) => b.textContent?.trim() === '原文');
    expect(originalBtn).toBeDefined();
    await act(async () => {
      originalBtn!.click();
    });
    expect(shadow.querySelectorAll('.it-trans-wrapper').length).toBe(0);
    // Host page translation must remain completely untouched
    expect(document.querySelector('#host-para [data-it-wrapper="1"]')?.textContent).toBe(
      '宿主页面原有译文'
    );

    // Switch theme to Sepia
    const sepiaBtn = shadow.querySelector('button[aria-label="护眼米黄"]') as HTMLButtonElement;
    expect(sepiaBtn).not.toBeNull();
    await act(async () => {
      sepiaBtn.click();
    });
    expect(shadow.querySelector('.itr-overlay')?.getAttribute('data-theme')).toBe('sepia');

    // First Esc when selection popup is open should NOT close reader
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(controller.isOpen()).toBe(true);

    // Once selection popup is closed, Esc closes reader and unlocks scroll
    selectionOpen = false;
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(controller.isOpen()).toBe(false);
    expect(document.querySelector('immer-translate-reader')).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
  });
});
