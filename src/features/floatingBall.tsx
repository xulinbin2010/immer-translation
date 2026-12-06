import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  BookOpenCheck,
  Eye,
  EyeOff,
  Languages,
  Loader2,
  Settings,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import type { AppConfig, DisplayMode, DisplayStyle } from '../types/config';
import type { PageStatus, YouTubeSubtitleStatus } from '../types/translation';

interface FloatingBallProps {
  config: AppConfig;
  status: PageStatus;
  ytStatus: YouTubeSubtitleStatus | null;
  onToggleTranslate: () => void;
  onSetDisplayMode: (mode: DisplayMode) => void;
  onChangePreset: (presetId: string) => void;
  onChangeStyle: (style: DisplayStyle) => void;
  onToggleDomainRule: (kind: 'auto' | 'never') => void;
  onToggleYouTubeSubtitles: () => void;
  onOpenOptions: () => void;
  onSaveTopPercent: (topPercent: number) => void;
  onHideTemporarily: () => void;
}

const STYLE_LABELS: Record<DisplayStyle, string> = {
  dimmed: '清新配色',
  underline: '虚线下划线',
  blockquote: '左侧竖线',
  highlight: '浅色高亮',
  'blur-learning': '学习模糊',
};

export const FloatingBallApp: React.FC<FloatingBallProps> = ({
  config,
  status,
  ytStatus,
  onToggleTranslate,
  onSetDisplayMode,
  onChangePreset,
  onChangeStyle,
  onToggleDomainRule,
  onToggleYouTubeSubtitles,
  onOpenOptions,
  onSaveTopPercent,
  onHideTemporarily,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hiddenOnPage, setHiddenOnPage] = useState(false);
  const [topPercent, setTopPercent] = useState(config.interactions.floatingBall.topPercent);
  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const startYRef = useRef(0);
  const startTopRef = useRef(topPercent);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setTopPercent(config.interactions.floatingBall.topPercent);
  }, [config.interactions.floatingBall.topPercent]);

  if (!config.interactions.floatingBall.enabled || hiddenOnPage) {
    return null;
  }

  const isRight = config.interactions.floatingBall.side !== 'left';
  const isActive = status.state !== 'idle';
  const isTranslating = status.state === 'translating';

  const isAutoDomain = config.domainRules.autoTranslateDomains.some(
    (d) => status.hostname === d || status.hostname.endsWith('.' + d)
  );
  const isNeverDomain = config.domainRules.neverTranslateDomains.some(
    (d) => status.hostname === d || status.hostname.endsWith('.' + d)
  );

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    draggingRef.current = true;
    movedRef.current = false;
    startYRef.current = e.clientY;
    startTopRef.current = topPercent;
    let latestPct = topPercent;

    const onMove = (ev: MouseEvent) => {
      if (!draggingRef.current) return;
      const dy = ev.clientY - startYRef.current;
      if (Math.abs(dy) > 4) movedRef.current = true;
      const pct = Math.max(8, Math.min(88, startTopRef.current + (dy / window.innerHeight) * 100));
      latestPct = pct;
      setTopPercent(pct);
    };

    const onUp = () => {
      if (draggingRef.current && movedRef.current) {
        onSaveTopPercent(Math.round(latestPct));
      }
      draggingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const openMenu = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setMenuOpen(true);
  };

  const scheduleClose = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => setMenuOpen(false), 220);
  };

  return (
    <div
      data-it-ui="1"
      className={`fixed z-[2147483640] select-none font-sans ${isRight ? 'right-0' : 'left-0'}`}
      style={{ top: `${topPercent}%` }}
      onMouseEnter={openMenu}
      onMouseLeave={scheduleClose}
    >
      <div className={`relative flex items-center ${isRight ? 'flex-row-reverse' : 'flex-row'}`}>
        {/* Main Ball */}
        <button
          type="button"
          onMouseDown={handleMouseDown}
          onClick={() => {
            if (!movedRef.current) onToggleTranslate();
          }}
          title="点击翻译 / 还原当前页面 (Alt+A)"
          className={`group flex h-10 w-10 items-center justify-center shadow-lg transition-all duration-200 cursor-pointer border ${
            isRight ? 'rounded-l-full pr-1 translate-x-1.5 hover:translate-x-0' : 'rounded-r-full pl-1 -translate-x-1.5 hover:translate-x-0'
          } ${
            isActive
              ? 'bg-blue-600 text-white border-blue-500'
              : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-blue-50 hover:text-blue-600'
          }`}
        >
          {isTranslating ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Languages className="h-5 w-5" />
          )}
        </button>

        {/* Quick Menu */}
        {menuOpen && (
          <div
            className={`absolute top-1/2 -translate-y-1/2 w-64 rounded-xl bg-white/98 backdrop-blur-md shadow-2xl border border-slate-200/90 p-3 text-xs text-slate-700 ${
              isRight ? 'right-12' : 'left-12'
            }`}
          >
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                ImmerTranslate
              </span>
              <span className="text-[11px] text-slate-400 truncate max-w-[110px]">
                {status.hostname}
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={onToggleTranslate}
                className={`w-full py-1.5 px-2.5 rounded-lg font-medium flex items-center justify-center gap-1.5 transition ${
                  isActive
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                {isActive ? '还原原文 (Alt+A)' : '翻译整页 (Alt+A)'}
              </button>

              {ytStatus?.isYouTubeWatch && (
                <button
                  type="button"
                  onClick={onToggleYouTubeSubtitles}
                  className={`w-full py-1.5 px-2.5 rounded-lg font-medium flex items-center justify-center gap-1.5 border transition ${
                    ytStatus.active
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Subtitles className="h-3.5 w-3.5" />
                  {ytStatus.active ? '关闭 YouTube 双语字幕' : '开启 YouTube 双语字幕'}
                </button>
              )}

              <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => onSetDisplayMode('bilingual')}
                  className={`py-1 rounded-md text-[11px] font-medium transition ${
                    config.display.mode === 'bilingual'
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  双语对照
                </button>
                <button
                  type="button"
                  onClick={() => onSetDisplayMode('translated-only')}
                  className={`py-1 rounded-md text-[11px] font-medium transition ${
                    config.display.mode === 'translated-only'
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  仅看译文
                </button>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">翻译引擎</label>
                <select
                  value={config.activePresetId}
                  onChange={(e) => onChangePreset(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {config.presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">译文样式</label>
                <select
                  value={config.display.style}
                  onChange={(e) => onChangeStyle(e.target.value as DisplayStyle)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {(Object.keys(STYLE_LABELS) as DisplayStyle[]).map((st) => (
                    <option key={st} value={st}>
                      {STYLE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1 pt-1">
                <button
                  type="button"
                  onClick={() => onToggleDomainRule('auto')}
                  className={`flex-1 py-1 px-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1 transition ${
                    isAutoDomain
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <BookOpenCheck className="h-3 w-3" />
                  {isAutoDomain ? '已设自动' : '总是翻译'}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleDomainRule('never')}
                  className={`flex-1 py-1 px-1.5 rounded-md border text-[11px] flex items-center justify-center gap-1 transition ${
                    isNeverDomain
                      ? 'bg-amber-50 border-amber-200 text-amber-700'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <Ban className="h-3 w-3" />
                  {isNeverDomain ? '已设忽略' : '永不翻译'}
                </button>
              </div>

              <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px] text-slate-500">
                <button
                  type="button"
                  onClick={() => {
                    setHiddenOnPage(true);
                    onHideTemporarily();
                  }}
                  className="flex items-center gap-1 hover:text-slate-800"
                >
                  <EyeOff className="h-3 w-3" /> 本页隐藏
                </button>
                <button
                  type="button"
                  onClick={onOpenOptions}
                  className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium"
                >
                  <Settings className="h-3 w-3" /> 更多设置
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const UndoToastApp: React.FC<{
  message: string | null;
  hasUndo: boolean;
  actionLabel?: string;
  onUndo: () => void;
  onClose: () => void;
}> = ({ message, hasUndo, actionLabel = '撤销', onUndo, onClose }) => {
  if (!message) return null;
  return (
    <div
      data-it-ui="1"
      className="fixed bottom-5 right-5 z-[2147483645] flex items-center gap-2.5 rounded-xl bg-slate-900/95 px-3.5 py-2.5 text-xs text-white shadow-xl backdrop-blur"
    >
      <Eye className="h-3.5 w-3.5 text-blue-400" />
      <span>{message}</span>
      {hasUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-500"
        >
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        className="text-slate-400 hover:text-white ml-1"
      >
        ×
      </button>
    </div>
  );
};
