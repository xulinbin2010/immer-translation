import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Columns2,
  Copy,
  GripHorizontal,
  Languages,
  Loader2,
  Rows2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { AppConfig } from '../types/config';
import type {
  BackgroundRequest,
  ExplainSelectionResponse,
  MessageResponse,
  TranslateInputResponse,
} from '../types/message';
import { resolveTranslationAppearance } from '../utils/colorUtils';
import { extractContextSentence, isEditableElement } from '../utils/domHelpers';
import { formatRuntimeError, isExtensionContextValid } from '../utils/runtimeSafe';
import { usePrefersDark } from '../utils/usePrefersDark';

interface SelectionState {
  text: string;
  contextSentence: string;
  mode: 'icon' | 'card';
  fromContextMenu?: boolean;
}

interface CardPosition {
  x: number;
  y: number;
}

function isEventInsideItUi(e: Event): boolean {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  for (const node of path) {
    if (node instanceof Element) {
      if (
        node.hasAttribute('data-it-ui') ||
        node.tagName.toLowerCase() === 'immer-translate-ui'
      ) {
        return true;
      }
    }
  }
  const target = e.target instanceof Element ? e.target : null;
  return Boolean(target?.closest('[data-it-ui]'));
}

function shouldDefaultSideBySide(text: string): boolean {
  return text.includes('\n') || text.length > 80;
}

function clampCardPosition(x: number, y: number, cardWidth: number): CardPosition {
  const effectiveWidth = Math.min(cardWidth, window.innerWidth * 0.92);
  const maxX = Math.max(12, window.innerWidth - effectiveWidth - 12);
  const maxY = Math.max(12, window.innerHeight - 140);
  return {
    x: Math.max(12, Math.min(maxX, x)),
    y: Math.max(12, Math.min(maxY, y)),
  };
}

function getCenteredCardPosition(cardWidth: number): CardPosition {
  const effectiveWidth = Math.min(cardWidth, window.innerWidth * 0.92);
  const centeredX = Math.round((window.innerWidth - effectiveWidth) / 2);
  const topY = Math.max(48, Math.min(160, Math.round(window.innerHeight * 0.16)));
  return clampCardPosition(centeredX, topY, cardWidth);
}

function renderFormattedParagraphs(text: string): React.ReactNode {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;
  const paragraphs = normalized.split(/\n{2,}/);
  return (
    <div className="space-y-2.5">
      {paragraphs.map((para, idx) => (
        <p key={idx} className="whitespace-pre-wrap break-words leading-relaxed">
          {para}
        </p>
      ))}
    </div>
  );
}

function findShadowRootFromEvent(e: Event): ShadowRoot | null {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  for (const node of path) {
    if (node instanceof ShadowRoot) {
      return node;
    }
  }
  return null;
}

function getSelectionForRoot(shadowRoot: ShadowRoot | null): Selection | null {
  if (shadowRoot) {
    const shadowSel = (
      shadowRoot as ShadowRoot & { getSelection?: () => Selection | null }
    ).getSelection?.();
    if (shadowSel && shadowSel.toString().trim()) {
      return shadowSel;
    }
  }
  return window.getSelection();
}

interface SelectionPopupProps {
  config: AppConfig;
  externalTriggerRef: React.MutableRefObject<((text: string) => void) | null>;
  onOpenChange?: (open: boolean) => void;
}

export const SelectionPopupApp: React.FC<SelectionPopupProps> = ({
  config,
  externalTriggerRef,
  onOpenChange,
}) => {
  const [selState, setSelState] = useState<SelectionState | null>(null);
  const [pos, setPos] = useState<CardPosition>({ x: 16, y: 16 });
  const [activeTab, setActiveTab] = useState<'translate' | 'explain'>('translate');
  const [layoutMode, setLayoutMode] = useState<'side' | 'stack'>('side');
  const [loadingTrans, setLoadingTrans] = useState(false);
  const [transResult, setTransResult] = useState('');
  const [transError, setTransError] = useState('');
  const [loadingExplain, setLoadingExplain] = useState(false);
  const [explainResult, setExplainResult] = useState<ExplainSelectionResponse | null>(null);
  const [explainError, setExplainError] = useState('');
  const [copied, setCopied] = useState(false);
  const isDark = usePrefersDark();

  const mouseUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const stopDragging = () => {
    if (dragCleanupRef.current) {
      dragCleanupRef.current();
      dragCleanupRef.current = null;
    }
  };

  useEffect(() => {
    onOpenChange?.(Boolean(selState));
    if (!selState) {
      stopDragging();
    }
  }, [selState, onOpenChange]);

  useEffect(() => {
    return () => {
      stopDragging();
    };
  }, []);

  useEffect(() => {
    externalTriggerRef.current = (text: string) => {
      if (mouseUpTimerRef.current) {
        clearTimeout(mouseUpTimerRef.current);
        mouseUpTimerRef.current = null;
      }
      stopDragging();
      const trimmed = text.trim();
      if (!trimmed) return;
      const sideBySide = shouldDefaultSideBySide(trimmed);
      const cardWidth = sideBySide ? 700 : 460;
      setLayoutMode(sideBySide ? 'side' : 'stack');
      setTransResult('');
      setTransError('');
      setExplainResult(null);
      setExplainError('');
      setActiveTab('translate');
      setPos(getCenteredCardPosition(cardWidth));
      setSelState({
        text: trimmed,
        contextSentence: trimmed,
        mode: 'card',
        fromContextMenu: true,
      });
    };
  }, [externalTriggerRef]);

  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (!config.interactions.selectionPopup.enabled) return;
      if (e.button !== 0) return;
      if (isEventInsideItUi(e)) return;
      const composedFirst = typeof e.composedPath === 'function' ? e.composedPath()[0] : null;
      const target =
        composedFirst instanceof Element
          ? composedFirst
          : e.target instanceof Element
            ? e.target
            : null;
      if (isEditableElement(target)) return;

      // Capture ShadowRoot synchronously before composedPath() resets after dispatch
      const shadowRoot = findShadowRootFromEvent(e);

      if (mouseUpTimerRef.current) {
        clearTimeout(mouseUpTimerRef.current);
      }
      mouseUpTimerRef.current = setTimeout(() => {
        mouseUpTimerRef.current = null;
        const selection = getSelectionForRoot(shadowRoot);
        const text = selection?.toString().trim() ?? '';
        if (!text || text.length > 5000) {
          return;
        }
        const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        if (!range) return;
        const rects =
          typeof range.getClientRects === 'function'
            ? Array.from(range.getClientRects()).filter((r) => r.width > 0 || r.height > 0)
            : [];
        const anchorRect = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect();
        const sideBySide = shouldDefaultSideBySide(text);
        const nextPos = config.interactions.selectionPopup.showMiniIcon
          ? clampCardPosition(anchorRect.right + 6, anchorRect.bottom + 6, 36)
          : getCenteredCardPosition(sideBySide ? 700 : 460);
        const contextSentence = extractContextSentence(selection);

        setLayoutMode(sideBySide ? 'side' : 'stack');
        setTransResult('');
        setTransError('');
        setExplainResult(null);
        setExplainError('');
        setActiveTab('translate');
        setPos(nextPos);
        setSelState({
          text,
          contextSentence,
          mode: config.interactions.selectionPopup.showMiniIcon ? 'icon' : 'card',
        });
      }, 20);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      if (isEventInsideItUi(e)) return;
      if (mouseUpTimerRef.current) {
        clearTimeout(mouseUpTimerRef.current);
        mouseUpTimerRef.current = null;
      }
      stopDragging();
      setSelState(null);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopDragging();
        setSelState(null);
      }
    };

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      if (mouseUpTimerRef.current) {
        clearTimeout(mouseUpTimerRef.current);
        mouseUpTimerRef.current = null;
      }
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [config.interactions.selectionPopup]);

  const selText = selState?.text ?? '';
  const selContext = selState?.contextSentence ?? '';
  const selMode = selState?.mode ?? null;

  useEffect(() => {
    if (!selText || selMode !== 'card') return;
    if (activeTab === 'translate' && !transResult && !loadingTrans && !transError) {
      void runTranslate(selText, config.activePresetId);
    } else if (activeTab === 'explain' && !explainResult && !loadingExplain && !explainError) {
      void runExplain(selText, selContext, config.activePresetId);
    }
  }, [selText, selContext, selMode, activeTab, config.activePresetId]);

  const runTranslate = async (text: string, usePresetId: string) => {
    setLoadingTrans(true);
    setTransError('');
    try {
      if (!isExtensionContextValid()) {
        throw new Error('Extension context invalidated');
      }
      const req: BackgroundRequest = {
        type: 'TRANSLATE_INPUT',
        payload: {
          text,
          targetLang: config.targetLang,
          presetId: usePresetId,
        },
      };
      const resp = (await chrome.runtime.sendMessage(
        req
      )) as MessageResponse<TranslateInputResponse>;
      if (!resp?.ok) throw new Error(resp?.error || '翻译失败');
      setTransResult(resp.data.text);
    } catch (err) {
      setTransError(formatRuntimeError(err));
    } finally {
      setLoadingTrans(false);
    }
  };

  const runExplain = async (text: string, contextSentence: string, usePresetId: string) => {
    setLoadingExplain(true);
    setExplainError('');
    try {
      if (!isExtensionContextValid()) {
        throw new Error('Extension context invalidated');
      }
      const req: BackgroundRequest = {
        type: 'EXPLAIN_SELECTION',
        payload: {
          text,
          contextSentence,
          targetLang: config.targetLang,
          presetId: usePresetId,
        },
      };
      const resp = (await chrome.runtime.sendMessage(
        req
      )) as MessageResponse<ExplainSelectionResponse>;
      if (!resp?.ok) throw new Error(resp?.error || '解释失败');
      setExplainResult(resp.data);
    } catch (err) {
      setExplainError(formatRuntimeError(err));
    } finally {
      setLoadingExplain(false);
    }
  };

  if (!selState || (!config.interactions.selectionPopup.enabled && !selState.fromContextMenu)) {
    return null;
  }

  if (selState.mode === 'icon') {
    return (
      <div
        data-it-ui="1"
        className="fixed z-[2147483642]"
        style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      >
        <button
          type="button"
          onClick={() => {
            const sideBySide = shouldDefaultSideBySide(selState.text);
            const targetWidth = sideBySide ? 700 : 460;
            setLayoutMode(sideBySide ? 'side' : 'stack');
            setPos(getCenteredCardPosition(targetWidth));
            setSelState({ ...selState, mode: 'card' });
          }}
          title="翻译选中文本"
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-blue-600 shadow-lg border border-slate-200 hover:bg-blue-600 hover:text-white dark:bg-slate-900 dark:text-blue-400 dark:border-slate-700 dark:hover:bg-blue-600 dark:hover:text-white transition cursor-pointer"
        >
          <Languages className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const isSide = activeTab === 'translate' && layoutMode === 'side';
  const cardWidth = isSide ? 700 : 460;
  const clampedPos = clampCardPosition(pos.x, pos.y, cardWidth);
  const appearance = resolveTranslationAppearance(config.display, isDark);

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as Element)?.closest('button')) return;
    e.preventDefault();
    stopDragging();

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = clampedPos.x;
    const origY = clampedPos.y;

    const onMove = (ev: MouseEvent) => {
      setPos(clampCardPosition(origX + (ev.clientX - startX), origY + (ev.clientY - startY), cardWidth));
    };

    const finish = () => {
      stopDragging();
    };

    // Capture phase ensures release/cancel is ALWAYS received even over Shadow DOM or host elements
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', finish, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('blur', finish, true);

    dragCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', finish, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      window.removeEventListener('blur', finish, true);
    };
  };

  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSpeak = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    window.speechSynthesis.speak(utter);
  };

  return (
    <div
      data-it-ui="1"
      data-testid="it-selection-card"
      className="fixed z-[2147483643] max-w-[92vw] rounded-2xl bg-white shadow-2xl border border-slate-200/90 text-slate-800 dark:bg-slate-900 dark:border-slate-700/90 dark:text-slate-200 text-xs overflow-hidden font-sans flex flex-col"
      style={{
        left: `${clampedPos.x}px`,
        top: `${clampedPos.y}px`,
        width: `${cardWidth}px`,
        maxHeight: '76vh',
      }}
    >
      {/* Header (draggable) */}
      <div
        data-testid="it-selection-header"
        onMouseDown={handleHeaderMouseDown}
        className="flex items-center justify-between bg-slate-50 px-3.5 py-2.5 border-b border-slate-100 dark:bg-slate-800/80 dark:border-slate-800 cursor-move select-none shrink-0"
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal className="h-3.5 w-3.5 text-slate-300 dark:text-slate-600 mr-0.5" />
          <button
            type="button"
            onClick={() => setActiveTab('translate')}
            className={`px-2.5 py-1 rounded-lg font-medium flex items-center gap-1 transition ${
              activeTab === 'translate'
                ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Languages className="h-3.5 w-3.5" /> 译文
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('explain')}
            className={`px-2.5 py-1 rounded-lg font-medium flex items-center gap-1 transition ${
              activeTab === 'explain'
                ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" /> AI 语境解释
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {activeTab === 'translate' && (
            <button
              type="button"
              onClick={() => setLayoutMode(layoutMode === 'side' ? 'stack' : 'side')}
              title={layoutMode === 'side' ? '切换为上下布局' : '切换为左右分栏'}
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:text-blue-600 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-blue-400 dark:hover:border-blue-500/70 transition"
            >
              {layoutMode === 'side' ? (
                <>
                  <Rows2 className="h-3 w-3" /> 上下
                </>
              ) : (
                <>
                  <Columns2 className="h-3 w-3" /> 左右
                </>
              )}
            </button>
          )}
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={() => {
              stopDragging();
              setSelState(null);
            }}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/50 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-700/70"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body (selectable text) */}
      <div className="p-4 flex-1 overflow-y-auto select-text cursor-text">
        {activeTab === 'translate' ? (
          <div className={isSide ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-start' : 'space-y-3'}>
            {/* Source Column */}
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 dark:bg-slate-800/70 dark:border-slate-700/70 p-3 flex flex-col gap-2 max-h-[56vh] overflow-y-auto">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 dark:text-slate-500 select-none">
                <span>原文</span>
                <button
                  type="button"
                  onClick={() => handleSpeak(selState.text)}
                  title="朗读原文"
                  className="text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 p-0.5"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="text-[13px] text-slate-700 dark:text-slate-200 select-text">
                {renderFormattedParagraphs(selState.text)}
              </div>
            </div>

            {/* Translation Column */}
            <div className="rounded-xl bg-blue-50/30 border border-slate-200/70 dark:bg-blue-950/25 dark:border-slate-700/70 p-3 flex flex-col gap-2 max-h-[56vh] overflow-y-auto">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 dark:text-slate-500 select-none">
                <span>译文</span>
                {!loadingTrans && transResult && (
                  <button
                    type="button"
                    onClick={() => void handleCopy(transResult)}
                    className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> 已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> 复制
                      </>
                    )}
                  </button>
                )}
              </div>

              {loadingTrans && (
                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 py-3">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
                  <span>正在翻译…</span>
                </div>
              )}

              {transError && (
                <div className="text-red-600 bg-red-50 dark:text-red-300 dark:bg-red-950/50 rounded-lg p-2.5">{transError}</div>
              )}

              {!loadingTrans && transResult && (
                <div
                  className="text-[14px] select-text"
                  style={{
                    color: appearance.textColor,
                    fontFamily: appearance.fontFamilyCss,
                  }}
                >
                  {renderFormattedParagraphs(transResult)}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2 bg-slate-50/80 dark:bg-slate-800/70 rounded-xl p-2.5 border border-slate-100 dark:border-slate-700/70 max-h-28 overflow-y-auto">
              <div className="text-xs text-slate-600 dark:text-slate-300 select-text">
                {renderFormattedParagraphs(selState.text)}
              </div>
              <button
                type="button"
                onClick={() => handleSpeak(selState.text)}
                title="朗读原文"
                className="shrink-0 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 p-0.5"
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {loadingExplain && (
              <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 py-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                <span>正在结合上下文分析…</span>
              </div>
            )}
            {explainError && (
              <div className="text-red-600 bg-red-50 dark:text-red-300 dark:bg-red-950/50 rounded-lg p-2">{explainError}</div>
            )}
            {!loadingExplain && explainResult && (
              <div className="space-y-2.5">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span
                    className="text-[15px] font-semibold"
                    style={{
                      color: appearance.textColor,
                      fontFamily: appearance.fontFamilyCss,
                    }}
                  >
                    {explainResult.translation}
                  </span>
                  {explainResult.phonetic && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      /{explainResult.phonetic}/
                    </span>
                  )}
                  {explainResult.partOfSpeech && (
                    <span className="rounded bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:text-blue-300">
                      {explainResult.partOfSpeech}
                    </span>
                  )}
                </div>

                <div className="text-xs text-slate-700 dark:text-slate-200 select-text">
                  {renderFormattedParagraphs(explainResult.briefExplanation)}
                </div>

                {explainResult.contextUsage && (
                  <div className="rounded-xl bg-indigo-50/70 p-2.5 text-[11px] text-indigo-900 border border-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-900/60 select-text">
                    <span className="font-semibold flex items-center gap-1 mb-0.5">
                      <BookOpen className="h-3 w-3" /> 当前语境解析
                    </span>
                    <div className="leading-relaxed">{explainResult.contextUsage}</div>
                  </div>
                )}

                {explainResult.examples && explainResult.examples.length > 0 && (
                  <div className="space-y-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 select-text">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">例句</div>
                    {explainResult.examples.map((ex, i) => (
                      <div key={i} className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        • {ex}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
