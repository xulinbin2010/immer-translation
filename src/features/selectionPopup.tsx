import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Languages,
  Loader2,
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
import { extractContextSentence, isEditableElement } from '../utils/domHelpers';
import { formatRuntimeError, isExtensionContextValid } from '../utils/runtimeSafe';

interface SelectionState {
  text: string;
  contextSentence: string;
  x: number;
  y: number;
  mode: 'icon' | 'card';
}

interface SelectionPopupProps {
  config: AppConfig;
  externalTriggerRef: React.MutableRefObject<((text: string) => void) | null>;
}

export const SelectionPopupApp: React.FC<SelectionPopupProps> = ({
  config,
  externalTriggerRef,
}) => {
  const [selState, setSelState] = useState<SelectionState | null>(null);
  const [activeTab, setActiveTab] = useState<'translate' | 'explain'>('translate');
  const [presetId, setPresetId] = useState(config.activePresetId);
  const [loadingTrans, setLoadingTrans] = useState(false);
  const [transResult, setTransResult] = useState('');
  const [transError, setTransError] = useState('');
  const [loadingExplain, setLoadingExplain] = useState(false);
  const [explainResult, setExplainResult] = useState<ExplainSelectionResponse | null>(null);
  const [explainError, setExplainError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setPresetId(config.activePresetId);
  }, [config.activePresetId]);

  useEffect(() => {
    externalTriggerRef.current = (text: string) => {
      if (!text.trim()) return;
      setSelState({
        text: text.trim(),
        contextSentence: text.trim(),
        x: Math.min(window.innerWidth - 340, window.innerWidth / 2 - 160),
        y: Math.min(window.innerHeight - 280, 120),
        mode: 'card',
      });
      setActiveTab('translate');
      setTransResult('');
      setExplainResult(null);
    };
  }, [externalTriggerRef]);

  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (!config.interactions.selectionPopup.enabled) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-it-ui]') || isEditableElement(target)) {
        return;
      }

      setTimeout(() => {
        const selection = window.getSelection();
        const text = selection?.toString().trim() ?? '';
        if (!text || text.length > 2000) {
          return;
        }
        const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        if (!range) return;
        const rect = range.getBoundingClientRect();
        const x = Math.max(12, Math.min(window.innerWidth - 360, rect.left));
        const y = Math.max(12, Math.min(window.innerHeight - 60, rect.bottom + 8));
        const contextSentence = extractContextSentence(selection);

        setTransResult('');
        setTransError('');
        setExplainResult(null);
        setExplainError('');
        setActiveTab('translate');
        setSelState({
          text,
          contextSentence,
          x,
          y,
          mode: config.interactions.selectionPopup.showMiniIcon ? 'icon' : 'card',
        });
      }, 15);
    };

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-it-ui]')) return;
      // Close when clicking outside Shadow DOM root
      const path = e.composedPath();
      const insideItUi = path.some(
        (node) => node instanceof HTMLElement && node.hasAttribute('data-it-ui')
      );
      if (!insideItUi) {
        setSelState(null);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelState(null);
    };

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [config.interactions.selectionPopup]);

  useEffect(() => {
    if (!selState || selState.mode !== 'card') return;
    if (activeTab === 'translate' && !transResult && !loadingTrans && !transError) {
      void runTranslate(selState.text, presetId);
    } else if (activeTab === 'explain' && !explainResult && !loadingExplain && !explainError) {
      void runExplain(selState.text, selState.contextSentence, presetId);
    }
  }, [selState, activeTab, presetId]);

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

  if (!selState || !config.interactions.selectionPopup.enabled) {
    return null;
  }

  if (selState.mode === 'icon') {
    return (
      <div
        data-it-ui="1"
        className="fixed z-[2147483642]"
        style={{ left: `${selState.x}px`, top: `${selState.y}px` }}
      >
        <button
          type="button"
          onClick={() => setSelState({ ...selState, mode: 'card' })}
          title="翻译选中文本"
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-blue-600 shadow-lg border border-slate-200 hover:bg-blue-600 hover:text-white transition cursor-pointer"
        >
          <Languages className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const cardTop = Math.min(window.innerHeight - 320, selState.y);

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
      className="fixed z-[2147483643] w-[350px] max-w-[92vw] rounded-xl bg-white shadow-2xl border border-slate-200 text-slate-800 text-xs overflow-hidden font-sans"
      style={{ left: `${selState.x}px`, top: `${Math.max(12, cardTop)}px` }}
    >
      {/* Header */}
      <div className="flex items-center justify-between bg-slate-50 px-3 py-2 border-b border-slate-100">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('translate')}
            className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 transition ${
              activeTab === 'translate'
                ? 'bg-white text-blue-600 shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Languages className="h-3.5 w-3.5" /> 译文
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('explain')}
            className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 transition ${
              activeTab === 'explain'
                ? 'bg-white text-blue-600 shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" /> AI 语境解释
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={presetId}
            onChange={(e) => {
              const nextId = e.target.value;
              setPresetId(nextId);
              setTransResult('');
              setExplainResult(null);
            }}
            className="max-w-[115px] rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
          >
            {config.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSelState(null)}
            className="text-slate-400 hover:text-slate-700 p-0.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-3 max-h-[280px] overflow-y-auto space-y-2.5">
        <div className="flex items-start justify-between gap-2 bg-slate-50/80 rounded-lg p-2 border border-slate-100">
          <p className="text-[11px] text-slate-600 line-clamp-3 leading-relaxed">
            {selState.text}
          </p>
          <button
            type="button"
            onClick={() => handleSpeak(selState.text)}
            title="朗读原文"
            className="shrink-0 text-slate-400 hover:text-blue-600 p-0.5"
          >
            <Volume2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {activeTab === 'translate' ? (
          <div>
            {loadingTrans && (
              <div className="flex items-center gap-1.5 text-slate-500 py-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                <span>正在翻译…</span>
              </div>
            )}
            {transError && (
              <div className="text-red-600 bg-red-50 rounded-lg p-2">{transError}</div>
            )}
            {!loadingTrans && transResult && (
              <div className="space-y-2">
                <div className="text-[13px] leading-relaxed text-slate-900 whitespace-pre-wrap">
                  {transResult}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleCopy(transResult)}
                    className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-600"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" /> 已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> 复制译文
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div>
            {loadingExplain && (
              <div className="flex items-center gap-1.5 text-slate-500 py-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                <span>正在结合上下文分析…</span>
              </div>
            )}
            {explainError && (
              <div className="text-red-600 bg-red-50 rounded-lg p-2">{explainError}</div>
            )}
            {!loadingExplain && explainResult && (
              <div className="space-y-2">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-[14px] font-semibold text-slate-900">
                    {explainResult.translation}
                  </span>
                  {explainResult.phonetic && (
                    <span className="text-[11px] text-slate-500 font-mono">
                      /{explainResult.phonetic}/
                    </span>
                  )}
                  {explainResult.partOfSpeech && (
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                      {explainResult.partOfSpeech}
                    </span>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-slate-700">
                  {explainResult.briefExplanation}
                </p>

                {explainResult.contextUsage && (
                  <div className="rounded-lg bg-indigo-50/70 p-2 text-[11px] text-indigo-900 border border-indigo-100">
                    <span className="font-semibold flex items-center gap-1 mb-0.5">
                      <BookOpen className="h-3 w-3" /> 当前语境解析
                    </span>
                    {explainResult.contextUsage}
                  </div>
                )}

                {explainResult.examples && explainResult.examples.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-slate-100">
                    <div className="text-[11px] font-medium text-slate-500">例句</div>
                    {explainResult.examples.map((ex, i) => (
                      <div key={i} className="text-[11px] text-slate-600 leading-relaxed">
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
