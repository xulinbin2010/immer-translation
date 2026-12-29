import React, { useEffect, useState } from 'react';
import {
  Ban,
  BookOpen,
  BookOpenCheck,
  ExternalLink,
  Languages,
  RefreshCw,
  Settings,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import { getConfig, updateConfig } from '../../src/storage/configStore';
import {
  COLOR_PRESETS,
  DEFAULT_CONFIG,
  TARGET_LANGUAGES,
  type AppConfig,
  type DisplayMode,
  type DisplayStyle,
  type TranslationScope,
} from '../../src/types/config';
import type { BackgroundRequest, TabCommand } from '../../src/types/message';
import type { PageStatus, ReaderModeStatus, YouTubeSubtitleStatus } from '../../src/types/translation';
import {
  getPageDisplayLabel,
  isFileUrl,
  isSupportedPageUrl,
} from '../../src/utils/urlPolicy';
import { usePrefersDark } from '../../src/utils/usePrefersDark';

type UnreachableReason =
  | 'restricted'
  | 'file-access-needed'
  | 'restricted-or-file'
  | 'failed';

function checkAllowedFileSchemeAccess(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!chrome.extension?.isAllowedFileSchemeAccess) {
      resolve(false);
      return;
    }
    chrome.extension.isAllowedFileSchemeAccess((allowed) => resolve(Boolean(allowed)));
  });
}

const STYLE_OPTIONS: Array<{ value: DisplayStyle; label: string }> = [
  { value: 'dimmed', label: '清新配色' },
  { value: 'underline', label: '虚线下划线' },
  { value: 'blockquote', label: '左侧竖线' },
  { value: 'highlight', label: '浅色高亮' },
  { value: 'blur-learning', label: '学习模糊' },
];

export const App: React.FC = () => {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [tabId, setTabId] = useState<number | null>(null);
  const [hostname, setHostname] = useState('');
  const [pageLabel, setPageLabel] = useState('');
  const [pageStatus, setPageStatus] = useState<PageStatus | null>(null);
  const [readerStatus, setReaderStatus] = useState<ReaderModeStatus | null>(null);
  const [ytStatus, setYtStatus] = useState<YouTubeSubtitleStatus | null>(null);
  const [unreachableReason, setUnreachableReason] = useState<UnreachableReason | null>(null);
  const [connecting, setConnecting] = useState(false);
  const isDark = usePrefersDark();

  useEffect(() => {
    void (async () => {
      const cfg = await getConfig();
      setConfig(cfg);

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) return;

      setTabId(tab.id);
      let parsedHost = '';
      try {
        const u = new URL(tab.url || '');
        parsedHost = u.protocol === 'file:' ? '' : u.hostname;
        setHostname(parsedHost);
      } catch {
        setHostname('');
      }
      setPageLabel(getPageDisplayLabel(tab.url));

      const allowedFileAccess = await checkAllowedFileSchemeAccess();

      if (isFileUrl(tab.url) && !allowedFileAccess) {
        setUnreachableReason('file-access-needed');
        return;
      }

      if (!tab.url && !allowedFileAccess) {
        setUnreachableReason('restricted-or-file');
        return;
      }

      if (!isSupportedPageUrl(tab.url)) {
        setUnreachableReason('restricted');
        return;
      }

      const fetchTabStatuses = async (targetTabId: number): Promise<boolean> => {
        try {
          const status = (await chrome.tabs.sendMessage(targetTabId, {
            type: 'PAGE_GET_STATUS',
          } satisfies TabCommand)) as PageStatus;
          setPageStatus(status);
          try {
            const reader = (await chrome.tabs.sendMessage(targetTabId, {
              type: 'READER_GET_STATUS',
            } satisfies TabCommand)) as ReaderModeStatus;
            setReaderStatus(reader);
          } catch {
            // Ignore
          }
          if (parsedHost.endsWith('youtube.com')) {
            try {
              const yt = (await chrome.tabs.sendMessage(targetTabId, {
                type: 'YT_GET_STATUS',
              } satisfies TabCommand)) as YouTubeSubtitleStatus;
              setYtStatus(yt);
            } catch {
              // Ignore
            }
          }
          return true;
        } catch {
          return false;
        }
      };

      const ok = await fetchTabStatuses(tab.id);
      if (ok) return;

      // Tab was already open before extension install/reload — hot-inject without refreshing page
      setConnecting(true);
      try {
        await chrome.runtime.sendMessage({
          type: 'ENSURE_TAB_INJECTED',
          payload: { tabId: tab.id, url: tab.url },
        } satisfies BackgroundRequest);
        await new Promise((r) => setTimeout(r, 150));
        const retried = await fetchTabStatuses(tab.id);
        if (!retried) {
          setUnreachableReason('failed');
        }
      } catch {
        setUnreachableReason('failed');
      } finally {
        setConnecting(false);
      }
    })();
  }, []);

  const sendTab = async <T,>(cmd: TabCommand): Promise<T | null> => {
    if (tabId == null) return null;
    try {
      return (await chrome.tabs.sendMessage(tabId, cmd)) as T;
    } catch {
      return null;
    }
  };

  const handleToggleTranslate = async () => {
    const next = await sendTab<PageStatus>({ type: 'PAGE_TOGGLE_TRANSLATE' });
    if (next) setPageStatus(next);
  };

  const handleRetranslate = async () => {
    const next = await sendTab<PageStatus>({ type: 'PAGE_RETRANSLATE' });
    if (next) setPageStatus(next);
  };

  const handleModeChange = async (mode: DisplayMode) => {
    const updated = await updateConfig((d) => ({ ...d, display: { ...d.display, mode } }));
    setConfig(updated);
    const next = await sendTab<PageStatus>({ type: 'PAGE_SET_DISPLAY_MODE', payload: { mode } });
    if (next) setPageStatus(next);
  };

  const handleScopeChange = async (scope: TranslationScope) => {
    const updated = await updateConfig((d) => ({ ...d, display: { ...d.display, scope } }));
    setConfig(updated);
    const next = await sendTab<PageStatus>({ type: 'PAGE_SET_SCOPE', payload: { scope } });
    if (next) setPageStatus(next);
  };

  const handleToggleYouTube = async () => {
    const next = await sendTab<YouTubeSubtitleStatus>({ type: 'YT_TOGGLE_SUBTITLES' });
    if (next) setYtStatus(next);
  };

  const handleToggleReader = async () => {
    const next = await sendTab<ReaderModeStatus>({ type: 'READER_TOGGLE' });
    if (next) {
      setReaderStatus(next);
      if (next.open) {
        window.close();
      }
    }
  };

  const handleDomainToggle = async (kind: 'auto' | 'never') => {
    if (!hostname) return;
    const updated = await updateConfig((draft) => {
      const autoList = draft.domainRules.autoTranslateDomains.filter((d) => d !== hostname);
      const neverList = draft.domainRules.neverTranslateDomains.filter((d) => d !== hostname);
      if (kind === 'auto') {
        const exists = draft.domainRules.autoTranslateDomains.includes(hostname);
        draft.domainRules.autoTranslateDomains = exists ? autoList : [...autoList, hostname];
        draft.domainRules.neverTranslateDomains = neverList;
      } else {
        const exists = draft.domainRules.neverTranslateDomains.includes(hostname);
        draft.domainRules.neverTranslateDomains = exists ? neverList : [...neverList, hostname];
        draft.domainRules.autoTranslateDomains = autoList;
      }
      return draft;
    });
    setConfig(updated);
  };

  const handleOpenExtensionDetails = () => {
    const extId = chrome.runtime?.id;
    const url = extId ? `chrome://extensions/?id=${extId}` : 'chrome://extensions/';
    void chrome.tabs.create({ url }).catch(() => {});
  };

  const isTranslated = pageStatus && pageStatus.state !== 'idle';
  const isAutoDomain = Boolean(
    hostname && config.domainRules.autoTranslateDomains.includes(hostname)
  );
  const isNeverDomain = Boolean(
    hostname && config.domainRules.neverTranslateDomains.includes(hostname)
  );

  return (
    <div className="p-3.5 space-y-3 font-sans">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">ImmerTranslate</h1>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate max-w-[190px]">
              {pageLabel || hostname || '当前页面'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void chrome.runtime.openOptionsPage().catch(() => {})}
          title="打开完整设置"
          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Action */}
      {connecting ? (
        <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/50 dark:border-blue-900/70 dark:text-blue-300">
          正在接入当前标签页…
        </div>
      ) : unreachableReason === 'file-access-needed' ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/60 dark:text-amber-300 space-y-2">
          <p className="leading-relaxed">
            本地文件（file://）需要开启文件访问权限。请在扩展详情页打开「允许访问文件网址」，然后刷新当前文件页面。
          </p>
          <button
            type="button"
            onClick={handleOpenExtensionDetails}
            className="w-full py-1.5 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            前往开启「允许访问文件网址」
          </button>
        </div>
      ) : unreachableReason === 'restricted-or-file' ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/60 dark:text-amber-300 space-y-2">
          <p className="leading-relaxed">
            当前页面暂不可用：可能是浏览器受限页面（如 chrome://），或您打开了本地文件（如 .md / .txt）但尚未开启「允许访问文件网址」。
          </p>
          <button
            type="button"
            onClick={handleOpenExtensionDetails}
            className="w-full py-1.5 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            打开扩展详情页开启文件权限
          </button>
        </div>
      ) : unreachableReason === 'restricted' ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/60 dark:text-amber-300">
          当前为浏览器系统受限页面（如 chrome:// 或应用商店），Chrome 不允许在此运行扩展。
        </div>
      ) : unreachableReason === 'failed' ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/60 dark:text-amber-300">
          当前页面暂无法接入翻译脚本，请稍后重试或刷新页面。
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void handleToggleTranslate()}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition ${
              isTranslated
                ? 'bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100'
                : 'bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 text-white'
            }`}
          >
            <Languages className="h-4 w-4" />
            {isTranslated ? '还原原文' : '翻译当前网页'}
          </button>
          {isTranslated && (
            <button
              type="button"
              onClick={() => void handleRetranslate()}
              title="重新翻译"
              className="px-2.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-blue-600 hover:border-blue-300 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:text-blue-400 dark:hover:border-blue-500/70 transition"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Reader Mode Quick Toggle */}
      {!connecting && !unreachableReason && (
        <button
          type="button"
          onClick={() => void handleToggleReader()}
          className={`w-full py-2 px-3 rounded-xl text-xs font-medium flex items-center justify-between border transition ${
            readerStatus?.open
              ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-900/60 dark:text-indigo-300'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <BookOpen className="h-4 w-4" />
            {readerStatus?.open ? '退出双语阅读模式' : '双语阅读模式'}
          </span>
          <span className="text-[11px] font-medium opacity-75">
            {readerStatus?.open
              ? readerStatus.translatedCount > 0
                ? `已译 ${readerStatus.translatedCount} 段`
                : '阅读中'
              : 'Alt+R'}
          </span>
        </button>
      )}

      {/* YouTube Subtitle Quick Toggle */}
      {ytStatus?.isYouTubeWatch && (
        <button
          type="button"
          onClick={() => void handleToggleYouTube()}
          className={`w-full py-2 px-3 rounded-xl text-xs font-medium flex items-center justify-between border transition ${
            ytStatus.active
              ? 'bg-red-50 border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-900/60 dark:text-red-300'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Subtitles className="h-4 w-4" />
            YouTube 双语字幕
          </span>
          <span className="text-[11px] font-semibold">
            {ytStatus.active ? `已开启 (${ytStatus.cueCount} 句)` : '点击开启'}
          </span>
        </button>
      )}

      {/* Display Mode Segmented */}
      <div className="grid grid-cols-2 gap-1 bg-slate-200/70 dark:bg-slate-800/90 p-1 rounded-xl">
        <button
          type="button"
          onClick={() => void handleModeChange('bilingual')}
          className={`py-1.5 rounded-lg text-xs font-medium transition ${
            config.display.mode === 'bilingual'
              ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          双语对照
        </button>
        <button
          type="button"
          onClick={() => void handleModeChange('translated-only')}
          className={`py-1.5 rounded-lg text-xs font-medium transition ${
            config.display.mode === 'translated-only'
              ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          仅看译文
        </button>
      </div>

      {/* Translation Scope Segmented */}
      <div className="grid grid-cols-2 gap-1 bg-slate-200/70 dark:bg-slate-800/90 p-1 rounded-xl">
        <button
          type="button"
          onClick={() => void handleScopeChange('smart')}
          className={`py-1.5 rounded-lg text-xs font-medium transition ${
            config.display.scope === 'smart'
              ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          智能正文
        </button>
        <button
          type="button"
          onClick={() => void handleScopeChange('full')}
          className={`py-1.5 rounded-lg text-xs font-medium transition ${
            config.display.scope === 'full'
              ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          全页（含菜单/卡片）
        </button>
      </div>

      {/* Engine / Target Lang / Style */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-2.5 text-xs">
        <div>
          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">当前翻译引擎</label>
          <select
            value={config.activePresetId}
            onChange={(e) => {
              const id = e.target.value;
              void updateConfig((d) => ({ ...d, activePresetId: id })).then(setConfig);
            }}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {config.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">目标语言</label>
            <select
              value={config.targetLang}
              onChange={(e) => {
                const targetLang = e.target.value;
                void updateConfig((d) => ({ ...d, targetLang })).then(setConfig);
              }}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {TARGET_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">译文样式</label>
            <select
              value={config.display.style}
              onChange={(e) => {
                const style = e.target.value as DisplayStyle;
                void updateConfig((d) => ({ ...d, display: { ...d.display, style } })).then(
                  setConfig
                );
              }}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {STYLE_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between pt-0.5">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">译文配色</span>
          <div className="flex items-center gap-1.5">
            {Object.values(COLOR_PRESETS).map((preset) => {
              const active = config.display.colorPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() => {
                    void updateConfig((d) => ({
                      ...d,
                      display: {
                        ...d.display,
                        colorPreset: preset.id,
                        accentColor: preset.light,
                      },
                    })).then(setConfig);
                  }}
                  className={`h-4 w-4 rounded-full transition ${
                    active
                      ? 'ring-2 ring-offset-1 ring-blue-500 dark:ring-offset-slate-900 scale-110'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: isDark ? preset.dark : preset.light }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Domain Rules & Stats */}
      {hostname && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleDomainToggle('auto')}
            className={`py-1.5 px-2.5 rounded-xl border text-xs flex items-center justify-center gap-1.5 transition ${
              isAutoDomain
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300 font-medium'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <BookOpenCheck className="h-3.5 w-3.5" />
            {isAutoDomain ? '已自动翻译此站' : '总是翻译此站'}
          </button>
          <button
            type="button"
            onClick={() => void handleDomainToggle('never')}
            className={`py-1.5 px-2.5 rounded-xl border text-xs flex items-center justify-center gap-1.5 transition ${
              isNeverDomain
                ? 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-900/60 dark:text-amber-300 font-medium'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Ban className="h-3.5 w-3.5" />
            {isNeverDomain ? '已忽略此站' : '永不翻译此站'}
          </button>
        </div>
      )}

      {pageStatus && pageStatus.translatedCount > 0 && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
          <span>本页已译 {pageStatus.translatedCount} 段</span>
          <span>缓存命中 {pageStatus.cachedCount} 段</span>
          {pageStatus.failedCount > 0 && (
            <span className="text-red-500 dark:text-red-400">失败 {pageStatus.failedCount}</span>
          )}
        </div>
      )}
    </div>
  );
};
