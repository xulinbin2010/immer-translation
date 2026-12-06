import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { applyDisplaySettingsVars } from '../../src/dom/renderer';
import { FloatingBallApp, UndoToastApp } from '../../src/features/floatingBall';
import { HoverTranslateController } from '../../src/features/hoverTranslate';
import { InputTranslateController, type UndoToastRequest } from '../../src/features/inputTranslate';
import { PageTranslateController } from '../../src/features/pageTranslate';
import { SelectionPopupApp } from '../../src/features/selectionPopup';
import { YouTubeSubtitlesController } from '../../src/features/youtubeSubtitles';
import { getConfig, subscribeConfig, updateConfig } from '../../src/storage/configStore';
import { DEFAULT_CONFIG, type AppConfig, type DisplayMode, type DisplayStyle } from '../../src/types/config';
import type { BackgroundRequest, TabCommand } from '../../src/types/message';
import type { PageStatus, YouTubeSubtitleStatus } from '../../src/types/translation';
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

    // Mount Shadow DOM UI for floating ball, selection card, and undo toast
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
          const [pageStatus, setPageStatus] = useState<PageStatus>(pageController.getStatus());
          const [ytStatus, setYtStatus] = useState<YouTubeSubtitleStatus | null>(
            ytController?.getStatus() ?? null
          );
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
            const unsubPage = pageController.subscribeStatus(setPageStatus);
            const unsubCfg = subscribeConfig((next) => {
              currentConfig = next;
              setCfg(next);
              applyDisplaySettingsVars(next.display);
              pageController.onConfigChanged(next);
              ytController?.updateConfig(next);
            });
            const ytInterval = ytController
              ? setInterval(() => setYtStatus(ytController.getStatus()), 1000)
              : null;
            return () => {
              unsubPage();
              unsubCfg();
              if (ytInterval) clearInterval(ytInterval);
            };
          }, []);

          const handleToggleDomain = async (kind: 'auto' | 'never') => {
            const host = window.location.hostname;
            await updateConfig((draft) => {
              const autoList = draft.domainRules.autoTranslateDomains.filter((d) => d !== host);
              const neverList = draft.domainRules.neverTranslateDomains.filter((d) => d !== host);
              if (kind === 'auto') {
                const exists = draft.domainRules.autoTranslateDomains.includes(host);
                draft.domainRules.autoTranslateDomains = exists ? autoList : [...autoList, host];
                draft.domainRules.neverTranslateDomains = neverList;
              } else {
                const exists = draft.domainRules.neverTranslateDomains.includes(host);
                draft.domainRules.neverTranslateDomains = exists ? neverList : [...neverList, host];
                draft.domainRules.autoTranslateDomains = autoList;
              }
              return draft;
            });
          };

          return (
            <>
              <FloatingBallApp
                config={cfg}
                status={pageStatus}
                ytStatus={ytStatus}
                onToggleTranslate={() => pageController.toggle()}
                onSetDisplayMode={(mode: DisplayMode) => {
                  void updateConfig((d) => ({ ...d, display: { ...d.display, mode } })).catch(() => {});
                  pageController.setDisplayMode(mode);
                }}
                onChangePreset={(presetId: string) => {
                  void updateConfig((d) => ({ ...d, activePresetId: presetId })).catch(() => {});
                }}
                onChangeStyle={(style: DisplayStyle) => {
                  void updateConfig((d) => ({ ...d, display: { ...d.display, style } })).catch(() => {});
                }}
                onToggleDomainRule={(kind) => void handleToggleDomain(kind).catch(() => {})}
                onToggleYouTubeSubtitles={() => {
                  void ytController?.toggle().then(setYtStatus).catch(() => {});
                }}
                onOpenOptions={() => {
                  if (chrome.runtime?.id) {
                    void chrome.runtime
                      .sendMessage({ type: 'OPEN_OPTIONS' } satisfies BackgroundRequest)
                      .catch(() => {});
                  }
                }}
                onSaveTopPercent={(topPercent: number) => {
                  void updateConfig((d) => ({
                    ...d,
                    interactions: {
                      ...d.interactions,
                      floatingBall: { ...d.interactions.floatingBall, topPercent },
                    },
                  })).catch(() => {});
                }}
                onHideTemporarily={() => {}}
              />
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
