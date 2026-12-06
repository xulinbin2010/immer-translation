import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { applyDisplaySettingsVars } from '../../src/dom/renderer';
import { HoverTranslateController } from '../../src/features/hoverTranslate';
import { InputTranslateController, type UndoToastRequest } from '../../src/features/inputTranslate';
import { PageTranslateController } from '../../src/features/pageTranslate';
import { SelectionPopupApp } from '../../src/features/selectionPopup';
import { UndoToastApp } from '../../src/features/toast';
import { YouTubeSubtitlesController } from '../../src/features/youtubeSubtitles';
import { getConfig, subscribeConfig, updateConfig } from '../../src/storage/configStore';
import { DEFAULT_CONFIG, type AppConfig } from '../../src/types/config';
import type { TabCommand } from '../../src/types/message';
import './ui.css';

export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'ui',
  async main(ctx) {
    if (!document.body) return;
    let currentConfig: AppConfig = await getConfig().catch(() => structuredClone(DEFAULT_CONFIG));
    const getLatestConfig = () => currentConfig;

    let toastSetter: ((req: UndoToastRequest | null) => void) | null = null;
    const pageController = new PageTranslateController(getLatestConfig, () => {
      toastSetter?.({
        message: '扩展已更新，请刷新当前页面以继续翻译',
        actionLabel: '刷新页面',
        onUndo: () => window.location.reload(),
      });
    });
    const hoverController = new HoverTranslateController(getLatestConfig);
    const isYouTube = window.location.hostname.endsWith('youtube.com');
    const ytController = isYouTube ? new YouTubeSubtitlesController(getLatestConfig) : null;

    const inputController = new InputTranslateController(getLatestConfig, (req) => {
      toastSetter?.(req);
    });

    const externalSelectionRef: React.MutableRefObject<((text: string) => void) | null> = {
      current: null,
    };

    // Mount Shadow DOM UI for selection card and undo/reload toast (zero page floating ball)
    const ui = await createShadowRootUi(ctx, {
      name: 'immer-translate-ui',
      position: 'inline',
      anchor: 'body',
      onMount(container) {
        const wrapper = document.createElement('div');
        wrapper.setAttribute('data-it-ui', '1');
        container.appendChild(wrapper);
        const root = ReactDOM.createRoot(wrapper);

        const OverlayRoot: React.FC = () => {
          const [cfg, setCfg] = useState<AppConfig>(currentConfig);
          const [toast, setToast] = useState<UndoToastRequest | null>(null);
          const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

          useEffect(() => {
            toastSetter = (req) => {
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              setToast(req);
              if (req) {
                toastTimerRef.current = setTimeout(() => setToast(null), 3800);
              }
            };
            return () => {
              toastSetter = null;
            };
          }, []);

          useEffect(() => {
            const unsubCfg = subscribeConfig((next) => {
              currentConfig = next;
              setCfg(next);
              applyDisplaySettingsVars(next.display);
              pageController.onConfigChanged(next);
              ytController?.updateConfig(next);
            });
            return () => {
              unsubCfg();
            };
          }, []);

          return (
            <>
              <SelectionPopupApp config={cfg} externalTriggerRef={externalSelectionRef} />
              <UndoToastApp
                message={toast?.message ?? null}
                hasUndo={Boolean(toast?.onUndo)}
                actionLabel={toast?.actionLabel}
                onUndo={() => {
                  toast?.onUndo?.();
                  setToast(null);
                }}
                onClose={() => setToast(null)}
              />
            </>
          );
        };

        root.render(<OverlayRoot />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });

    ui.mount();
    pageController.init();
    hoverController.start();
    inputController.start();
    ytController?.start();

    const colorSchemeMq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onColorSchemeChange = () => applyDisplaySettingsVars(currentConfig.display);
    colorSchemeMq?.addEventListener?.('change', onColorSchemeChange);

    // SPA navigation listeners
    const origPushState = history.pushState;
    const origReplaceState = history.replaceState;
    const onPopState = () => pageController.handleUrlChange();
    history.pushState = function (...args) {
      origPushState.apply(this, args);
      pageController.handleUrlChange();
    };
    history.replaceState = function (...args) {
      origReplaceState.apply(this, args);
      pageController.handleUrlChange();
    };
    window.addEventListener('popstate', onPopState);

    // Handle runtime messages from Popup / Background
    const onRuntimeMessage = (
      msg: TabCommand,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response?: unknown) => void
    ) => {
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return false;

      if (msg.type === 'PAGE_TOGGLE_TRANSLATE') {
        pageController.toggle();
        sendResponse(pageController.getStatus());
        return false;
      }
      if (msg.type === 'PAGE_SET_DISPLAY_MODE') {
        pageController.setDisplayMode(msg.payload.mode);
        void updateConfig((d) => ({
          ...d,
          display: { ...d.display, mode: msg.payload.mode },
        })).catch(() => {});
        sendResponse(pageController.getStatus());
        return false;
      }
      if (msg.type === 'PAGE_GET_STATUS') {
        sendResponse(pageController.getStatus());
        return false;
      }
      if (msg.type === 'PAGE_RETRANSLATE') {
        pageController.retranslate();
        sendResponse(pageController.getStatus());
        return false;
      }
      if (msg.type === 'YT_GET_STATUS') {
        sendResponse(
          ytController?.getStatus() ?? {
            isYouTubeWatch: false,
            active: false,
            hasTracks: false,
            cueCount: 0,
            loading: false,
          }
        );
        return false;
      }
      if (msg.type === 'YT_TOGGLE_SUBTITLES') {
        if (!ytController) {
          sendResponse({ isYouTubeWatch: false, active: false, hasTracks: false, cueCount: 0, loading: false });
          return false;
        }
        void ytController
          .toggle()
          .then(sendResponse)
          .catch(() =>
            sendResponse({
              isYouTubeWatch: false,
              active: false,
              hasTracks: false,
              cueCount: 0,
              loading: false,
            })
          );
        return true;
      }
      if (msg.type === 'CONTEXT_TRANSLATE_SELECTION') {
        externalSelectionRef.current?.(msg.payload.text);
        sendResponse({ ok: true });
        return false;
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(onRuntimeMessage);

    ctx.onInvalidated(() => {
      colorSchemeMq?.removeEventListener?.('change', onColorSchemeChange);
      window.removeEventListener('popstate', onPopState);
      history.pushState = origPushState;
      history.replaceState = origReplaceState;
      if (chrome.runtime?.id) {
        chrome.runtime.onMessage.removeListener(onRuntimeMessage);
      }
      pageController.dispose();
      hoverController.dispose();
      inputController.dispose();
      ytController?.dispose();
    });
  },
});
