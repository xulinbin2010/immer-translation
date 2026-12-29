import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { applyDisplaySettingsVars } from '../../src/dom/renderer';
import { InputTranslateController, type UndoToastRequest } from '../../src/features/inputTranslate';
import { PageTranslateController } from '../../src/features/pageTranslate';
import { ReaderModeController } from '../../src/features/readerMode';
import { SelectionPopupApp } from '../../src/features/selectionPopup';
import { UndoToastApp } from '../../src/features/toast';
import { YouTubeSubtitlesController } from '../../src/features/youtubeSubtitles';
import { getConfig, subscribeConfig, updateConfig } from '../../src/storage/configStore';
import { DEFAULT_CONFIG, type AppConfig } from '../../src/types/config';
import type { BackgroundRequest, TabCommand } from '../../src/types/message';
import { isExtensionContextValid } from '../../src/utils/runtimeSafe';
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
    let pageActive = false;
    let pageTranslating = false;
    let ytActive = false;
    let readerActive = false;
    let readerTranslating = false;
    let selectionPopupOpen = false;
    let lastIconKey = '';

    const syncTabIcon = () => {
      if (!isExtensionContextValid()) return;
      const active = pageActive || ytActive || readerActive;
      const translating = pageTranslating || readerTranslating;
      const key = `${active}:${translating}`;
      if (key === lastIconKey) return;
      lastIconKey = key;
      void chrome.runtime
        .sendMessage({
          type: 'UPDATE_TAB_ICON',
          payload: { active, translating },
        } satisfies BackgroundRequest)
        .catch(() => {});
    };

    const readerController = new ReaderModeController({
      getConfig: getLatestConfig,
      hasOpenSelectionPopup: () => selectionPopupOpen,
      onNotify: (message) => {
        toastSetter?.({ message });
      },
      onContextInvalidated: () => {
        toastSetter?.({
          message: '扩展已更新，请刷新当前页面以继续翻译',
          actionLabel: '刷新页面',
          onUndo: () => window.location.reload(),
        });
      },
      onStatusChange: (status) => {
        readerActive = status.open;
        readerTranslating = status.open && status.state === 'translating';
        syncTabIcon();
      },
    });

    const isYouTube = window.location.hostname.endsWith('youtube.com');
    const ytController = isYouTube
      ? new YouTubeSubtitlesController(getLatestConfig, (ytStatus) => {
          ytActive = ytStatus.active;
          syncTabIcon();
        })
      : null;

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
              readerController.onConfigChanged(next);
              ytController?.updateConfig(next);
            });
            return () => {
              unsubCfg();
            };
          }, []);

          return (
            <>
              <SelectionPopupApp
                config={cfg}
                externalTriggerRef={externalSelectionRef}
                onOpenChange={(open) => {
                  selectionPopupOpen = open;
                }}
              />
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

    const unsubPageStatus = pageController.subscribeStatus((status) => {
      pageActive = status.state !== 'idle';
      pageTranslating = status.state === 'translating';
      syncTabIcon();
    });

    ui.mount();
    pageController.init();
    inputController.start();
    ytController?.start();
    syncTabIcon();

    const colorSchemeMq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onColorSchemeChange = () => applyDisplaySettingsVars(currentConfig.display);
    colorSchemeMq?.addEventListener?.('change', onColorSchemeChange);

    // SPA navigation listeners
    const origPushState = history.pushState;
    const origReplaceState = history.replaceState;
    const handleNavChange = () => {
      pageController.handleUrlChange();
      readerController.handleUrlChange();
    };
    const onPopState = () => handleNavChange();
    history.pushState = function (...args) {
      origPushState.apply(this, args);
      handleNavChange();
    };
    history.replaceState = function (...args) {
      origReplaceState.apply(this, args);
      handleNavChange();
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
      if (msg.type === 'PAGE_SET_SCOPE') {
        currentConfig = {
          ...currentConfig,
          display: { ...currentConfig.display, scope: msg.payload.scope },
        };
        pageController.setScope(msg.payload.scope);
        void updateConfig((d) => ({
          ...d,
          display: { ...d.display, scope: msg.payload.scope },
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
      if (msg.type === 'READER_TOGGLE') {
        sendResponse(readerController.toggle());
        return false;
      }
      if (msg.type === 'READER_GET_STATUS') {
        sendResponse(readerController.getStatus());
        return false;
      }
      if (msg.type === 'CONTEXT_TRANSLATE_SELECTION') {
        const readerSelection = readerController.getActiveSelectionText();
        const liveSelection = readerSelection || window.getSelection()?.toString().trim();
        externalSelectionRef.current?.(liveSelection || msg.payload.text);
        sendResponse({ ok: true });
        return false;
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(onRuntimeMessage);

    ctx.onInvalidated(() => {
      unsubPageStatus();
      colorSchemeMq?.removeEventListener?.('change', onColorSchemeChange);
      window.removeEventListener('popstate', onPopState);
      history.pushState = origPushState;
      history.replaceState = origReplaceState;
      if (chrome.runtime?.id) {
        chrome.runtime.onMessage.removeListener(onRuntimeMessage);
      }
      readerController.dispose();
      pageController.dispose();
      inputController.dispose();
      ytController?.dispose();
    });
  },
});
