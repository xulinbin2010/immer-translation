import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../../types/config';
import { SelectionPopupApp } from '../selectionPopup';

describe('SelectionPopupApp', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;
  let sendMessageMock: ReturnType<typeof vi.fn>;
  let externalTriggerRef: React.MutableRefObject<((text: string) => void) | null>;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
    externalTriggerRef = { current: null };

    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    sendMessageMock = vi.fn().mockResolvedValue({
      ok: true,
      data: { text: '你好世界\n\n第二段内容' },
    });

    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test-ext-id',
        sendMessage: sendMessageMock,
      },
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('stops dragging when mouseup fires over the card and never gets stuck in drag mode', async () => {
    await act(async () => {
      root.render(
        <SelectionPopupApp config={DEFAULT_CONFIG} externalTriggerRef={externalTriggerRef} />
      );
    });

    await act(async () => {
      externalTriggerRef.current?.('Hello world.\n\nSecond paragraph.');
    });

    const card = container.querySelector('[data-testid="it-selection-card"]') as HTMLElement;
    const header = container.querySelector('[data-testid="it-selection-header"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(header).not.toBeNull();

    const startLeft = parseFloat(card.style.left);
    const startTop = parseFloat(card.style.top);

    // Start dragging header
    await act(async () => {
      header.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 400, clientY: 120 })
      );
    });

    await act(async () => {
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 460, clientY: 160 }));
    });

    const movedLeft = parseFloat(card.style.left);
    const movedTop = parseFloat(card.style.top);
    expect(movedLeft).toBe(startLeft + 60);
    expect(movedTop).toBe(startTop + 40);

    // Release mouse directly over the card itself (previously swallowed by stopPropagation)
    await act(async () => {
      card.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 460, clientY: 160 }));
    });

    // Subsequent mousemove must NOT move the card
    await act(async () => {
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 600, clientY: 300 }));
    });

    expect(parseFloat(card.style.left)).toBe(movedLeft);
    expect(parseFloat(card.style.top)).toBe(movedTop);

    // Dragging did NOT re-trigger translation calls
    expect(sendMessageMock).toHaveBeenCalledTimes(1);
  });

  it('keeps card open when clicking inside and closes on Escape or outside click', async () => {
    await act(async () => {
      root.render(
        <SelectionPopupApp config={DEFAULT_CONFIG} externalTriggerRef={externalTriggerRef} />
      );
    });

    await act(async () => {
      externalTriggerRef.current?.('First line.\n\nSecond line.');
    });

    const card = container.querySelector('[data-testid="it-selection-card"]') as HTMLElement;
    expect(card).not.toBeNull();

    // Clicking inside the card body must keep it open
    await act(async () => {
      card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      card.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    });
    expect(container.querySelector('[data-testid="it-selection-card"]')).not.toBeNull();

    // Clicking outside on document.body closes the card
    await act(async () => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(container.querySelector('[data-testid="it-selection-card"]')).toBeNull();

    // Re-open and test Escape
    await act(async () => {
      externalTriggerRef.current?.('Another text');
    });
    expect(container.querySelector('[data-testid="it-selection-card"]')).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="it-selection-card"]')).toBeNull();
  });

  it('expands mini icon to card and does not revert back to icon after 20ms', async () => {
    const p = document.createElement('p');
    p.textContent = 'Select me for translation';
    document.body.appendChild(p);

    const range = document.createRange();
    range.selectNodeContents(p);
    const mockRect = {
      left: 100,
      bottom: 200,
      top: 180,
      right: 250,
      width: 150,
      height: 20,
    } as DOMRect;
    range.getBoundingClientRect = () => mockRect;
    range.getClientRects = () => [mockRect] as unknown as DOMRectList;

    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    await act(async () => {
      root.render(
        <SelectionPopupApp config={DEFAULT_CONFIG} externalTriggerRef={externalTriggerRef} />
      );
    });

    await act(async () => {
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
      await new Promise((r) => setTimeout(r, 40));
    });

    const iconBtn = container.querySelector('button[title="翻译选中文本"]') as HTMLButtonElement;
    expect(iconBtn).not.toBeNull();
    const iconWrapper = iconBtn.parentElement as HTMLElement;
    expect(parseFloat(iconWrapper.style.left)).toBeGreaterThanOrEqual(mockRect.right);

    await act(async () => {
      iconBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      iconBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
      iconBtn.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    const card = container.querySelector('[data-testid="it-selection-card"]') as HTMLElement;
    expect(card).not.toBeNull();
    // Centered horizontally: (1280 - 460) / 2 = 410; vertically slightly above center: 800 * 0.16 = 128
    expect(parseFloat(card.style.left)).toBe(410);
    expect(parseFloat(card.style.top)).toBe(128);
    p.remove();
  });

  it('uses dark-mode translation text color when browser prefers-color-scheme is dark', async () => {
    let matches = true;
    let changeHandler: ((event: MediaQueryListEvent) => void) | null = null;
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-color-scheme: dark)' ? matches : false,
        media: query,
        addEventListener: (_event: string, cb: (event: MediaQueryListEvent) => void) => {
          changeHandler = cb;
        },
        removeEventListener: vi.fn(),
      }))
    );

    await act(async () => {
      root.render(
        <SelectionPopupApp config={DEFAULT_CONFIG} externalTriggerRef={externalTriggerRef} />
      );
    });

    await act(async () => {
      externalTriggerRef.current?.('Hello dark mode');
      await Promise.resolve();
    });

    const transParagraph = Array.from(container.querySelectorAll('p')).find((el) =>
      el.textContent?.includes('你好世界')
    );
    const transBox = transParagraph?.closest('[style*="color"]') as HTMLElement | null;
    expect(transBox).not.toBeNull();
    // ocean-blue dark color is #7dd3fc -> rgb(125, 211, 252)
    expect(transBox?.style.color).toBe('rgb(125, 211, 252)');

    // Switching browser back to light updates translation color reactively
    matches = false;
    await act(async () => {
      changeHandler?.({ matches: false } as MediaQueryListEvent);
    });
    // ocean-blue light color is #1d5fa7 -> rgb(29, 95, 167)
    expect(transBox?.style.color).toBe('rgb(29, 95, 167)');
  });
});
