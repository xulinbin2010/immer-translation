import React, { useEffect, useState } from 'react';
import {
  BookText,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  MousePointerClick,
  Palette,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  exportConfigJson,
  getConfig,
  importConfigJson,
  saveConfig,
} from '../../src/storage/configStore';
import {
  COLOR_PRESETS,
  DEFAULT_CONFIG,
  ENGINE_TEMPLATES,
  FONT_FAMILY_PRESETS,
  TARGET_LANGUAGES,
  type AppConfig,
  type ColorPresetId,
  type DisplayStyle,
  type EnginePreset,
  type EngineType,
  type SiteRule,
  type TranslationFontFamily,
  type TranslationScope,
} from '../../src/types/config';
import { resolveTranslationAppearance } from '../../src/utils/colorUtils';
import type {
  BackgroundRequest,
  CacheStatsResponse,
  MessageResponse,
  TestEngineResponse,
} from '../../src/types/message';

type SectionId = 'engines' | 'prompts' | 'display' | 'interactions' | 'sites' | 'backup';

const NAV_ITEMS: Array<{ id: SectionId; label: string; icon: React.ReactNode }> = [
  { id: 'engines', label: '翻译引擎', icon: <Cpu className="h-4 w-4" /> },
  { id: 'prompts', label: 'Prompt 与术语表', icon: <BookText className="h-4 w-4" /> },
  { id: 'display', label: '外观与显示', icon: <Palette className="h-4 w-4" /> },
  { id: 'interactions', label: '交互与 YouTube', icon: <MousePointerClick className="h-4 w-4" /> },
  { id: 'sites', label: '站点与规则', icon: <Globe className="h-4 w-4" /> },
  { id: 'backup', label: '缓存与备份', icon: <Database className="h-4 w-4" /> },
];

export const App: React.FC = () => {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [section, setSection] = useState<SectionId>('engines');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(DEFAULT_CONFIG.activePresetId);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [saveNotice, setSaveNotice] = useState('');
  const [cacheStats, setCacheStats] = useState<CacheStatsResponse>({ count: 0, estimatedBytes: 0 });
  const [redactOnExport, setRedactOnExport] = useState(true);
  const [bulkGlossaryText, setBulkGlossaryText] = useState('');
  const [newAutoDomain, setNewAutoDomain] = useState('');
  const [newNeverDomain, setNewNeverDomain] = useState('');
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('it_options_sidebar_width'));
    return Number.isFinite(saved) && saved >= 176 && saved <= 340 ? saved : 224;
  });
  const [fullWidth, setFullWidth] = useState<boolean>(() => {
    return localStorage.getItem('it_options_full_width') === '1';
  });

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    let latestWidth = startWidth;

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(176, Math.min(340, startWidth + (ev.clientX - startX)));
      latestWidth = next;
      setSidebarWidth(next);
    };

    const onUp = () => {
      localStorage.setItem('it_options_sidebar_width', String(Math.round(latestWidth)));
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    void (async () => {
      const cfg = await getConfig();
      setConfig(cfg);
      setSelectedPresetId(cfg.activePresetId);
      void loadCacheStats();
    })();
  }, []);

  const loadCacheStats = async () => {
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'CACHE_STATS',
      } satisfies BackgroundRequest)) as MessageResponse<CacheStatsResponse>;
      if (resp?.ok) setCacheStats(resp.data);
    } catch {
      // Ignore
    }
  };

  const persist = async (next: AppConfig) => {
    const saved = await saveConfig(next);
    setConfig(saved);
    setSaveNotice('已保存');
    setTimeout(() => setSaveNotice(''), 1600);
  };

  const selectedPreset =
    config.presets.find((p) => p.id === selectedPresetId) ?? config.presets[0];

  const updatePreset = (patch: Partial<EnginePreset>) => {
    const next: AppConfig = {
      ...config,
      presets: config.presets.map((p) =>
        p.id === selectedPreset.id ? { ...p, ...patch } : p
      ),
    };
    void persist(next);
  };

  const addPresetFromTemplate = (tplIndex: number) => {
    const tpl = ENGINE_TEMPLATES[tplIndex];
    const id = `preset-${Date.now()}`;
    const newPreset: EnginePreset = {
      ...tpl,
      id,
      name: `${tpl.name}`,
    };
    const next: AppConfig = {
      ...config,
      presets: [...config.presets, newPreset],
      activePresetId: id,
    };
    setSelectedPresetId(id);
    setTestResult(null);
    void persist(next);
  };

  const deletePreset = (id: string) => {
    if (config.presets.length <= 1) return;
    const remaining = config.presets.filter((p) => p.id !== id);
    const next: AppConfig = {
      ...config,
      presets: remaining,
      activePresetId:
        config.activePresetId === id ? remaining[0].id : config.activePresetId,
    };
    setSelectedPresetId(remaining[0].id);
    void persist(next);
  };

  const handleTestEngine = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'TEST_ENGINE',
        payload: { preset: selectedPreset },
      } satisfies BackgroundRequest)) as MessageResponse<TestEngineResponse>;
      if (resp?.ok) {
        setTestResult({
          ok: true,
          message: `连接成功 (${resp.data.latencyMs}ms) — 示例译文: ${resp.data.sampleOutput}`,
        });
      } else {
        setTestResult({ ok: false, message: resp?.error || '连接失败' });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleExport = () => {
    const json = exportConfigJson(config, { includeApiKeys: !redactOnExport });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `immer-translate-config${redactOnExport ? '-redacted' : ''}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const merged = importConfigJson(text, config);
      await persist(merged);
      setSelectedPresetId(merged.activePresetId);
      alert('配置导入成功！');
    } catch (err) {
      alert(err instanceof Error ? err.message : '导入失败');
    } finally {
      e.target.value = '';
    }
  };

  const handleBulkGlossaryImport = () => {
    const lines = bulkGlossaryText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const added = lines
      .map((line, idx) => {
        const sep = line.includes('=') ? '=' : line.includes('\t') ? '\t' : ',';
        const [src, ...rest] = line.split(sep);
        const tgt = rest.join(sep).trim();
        if (!src?.trim() || !tgt) return null;
        return {
          id: `g-${Date.now()}-${idx}`,
          source: src.trim(),
          target: tgt,
          caseSensitive: false,
          enabled: true,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (added.length > 0) {
      void persist({ ...config, glossary: [...config.glossary, ...added] });
      setBulkGlossaryText('');
    }
  };

  const activePrompt =
    config.prompts.find((p) => p.id === config.activePromptId) ?? config.prompts[0];

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-200">
      {/* Sidebar */}
      <aside
        className="bg-white border-r border-slate-200 dark:bg-slate-900 dark:border-slate-800 p-4 flex flex-col justify-between shrink-0 select-none"
        style={{ width: `${sidebarWidth}px` }}
      >
        <div>
          <div className="flex items-center gap-2.5 mb-7">
            <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-slate-900 dark:text-slate-100 truncate">ImmerTranslate</div>
              <div className="text-xs text-slate-400 dark:text-slate-500 truncate">个人双语翻译工作台</div>
            </div>
          </div>
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  section === item.id
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="text-xs text-slate-400 dark:text-slate-500 space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
            <span>内容区宽度</span>
            <button
              type="button"
              onClick={() => {
                const next = !fullWidth;
                setFullWidth(next);
                localStorage.setItem('it_options_full_width', next ? '1' : '0');
              }}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {fullWidth ? '全宽铺满' : '标准居中'}
            </button>
          </div>
          <div>输入框连按 3 次空格原地翻译</div>
          {saveNotice && (
            <div className="text-emerald-600 dark:text-emerald-400 font-medium pt-1">✓ {saveNotice}</div>
          )}
        </div>
      </aside>

      {/* Draggable Sidebar Divider */}
      <div
        onMouseDown={handleResizeMouseDown}
        title="左右拖拽调整侧边栏宽度"
        className="w-1.5 shrink-0 cursor-col-resize bg-transparent hover:bg-blue-400/50 active:bg-blue-500 transition-colors"
      />

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-x-auto">
        <div className={fullWidth ? 'w-full' : 'max-w-5xl mx-auto'}>
        {/* Section 1: Engines */}
        {section === 'engines' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">翻译引擎预设</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                支持 OpenAI 兼容协议（DeepSeek / OpenRouter / 阿里云百炼 / Ollama）、Anthropic Claude、Google Gemini 及免费兜底引擎。API Key 仅保存在本机浏览器。
              </p>
            </div>

            {/* Quick Add Templates */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-2.5">
                一键添加预设模板
              </div>
              <div className="flex flex-wrap gap-2">
                {ENGINE_TEMPLATES.map((tpl, idx) => (
                  <button
                    key={tpl.name}
                    type="button"
                    onClick={() => addPresetFromTemplate(idx)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/70 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Preset List */}
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 h-fit min-w-0">
                {config.presets.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedPresetId(p.id);
                      setTestResult(null);
                    }}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer text-sm transition ${
                      selectedPreset.id === p.id
                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-medium'
                        : 'hover:bg-slate-50 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <div className="truncate pr-2">
                      <div className="truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        {p.type} · {p.model}
                      </div>
                    </div>
                    {config.activePresetId === p.id && (
                      <span className="shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] text-white">
                        使用中
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* Preset Detail Editor */}
              <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 min-w-0">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{selectedPreset.name}</div>
                  <div className="flex items-center gap-2">
                    {config.activePresetId !== selectedPreset.id && (
                      <button
                        type="button"
                        onClick={() =>
                          void persist({ ...config, activePresetId: selectedPreset.id })
                        }
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 dark:hover:bg-blue-500"
                      >
                        设为当前引擎
                      </button>
                    )}
                    {config.presets.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deletePreset(selectedPreset.id)}
                        className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">预设名称</label>
                    <input
                      type="text"
                      value={selectedPreset.name}
                      onChange={(e) => updatePreset({ name: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">协议类型</label>
                    <select
                      value={selectedPreset.type}
                      onChange={(e) =>
                        updatePreset({ type: e.target.value as EngineType })
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="openai-compatible">OpenAI 兼容协议</option>
                      <option value="claude">Anthropic Claude</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="google-free">Google 免费翻译</option>
                      <option value="microsoft-free">微软 Edge 免费翻译</option>
                    </select>
                  </div>
                </div>

                {selectedPreset.type !== 'google-free' &&
                  selectedPreset.type !== 'microsoft-free' && (
                    <>
                      <div>
                        <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">API Key</label>
                        <div className="relative">
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={selectedPreset.apiKey}
                            placeholder="sk-... (本地 Ollama 可留空)"
                            onChange={(e) => updatePreset({ apiKey: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 pr-9 text-sm font-mono text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey(!showKey)}
                            className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            {showKey ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Base URL</label>
                          <input
                            type="text"
                            value={selectedPreset.baseUrl}
                            onChange={(e) => updatePreset({ baseUrl: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">模型名称</label>
                          <input
                            type="text"
                            value={selectedPreset.model}
                            onChange={(e) => updatePreset({ model: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </>
                  )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Temperature</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="2"
                      value={selectedPreset.temperature}
                      onChange={(e) =>
                        updatePreset({ temperature: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">最大并发</label>
                    <input
                      type="number"
                      min="1"
                      max="12"
                      value={selectedPreset.maxConcurrency}
                      onChange={(e) =>
                        updatePreset({ maxConcurrency: Number(e.target.value) || 3 })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">每批段落数</label>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={selectedPreset.maxBatchItems}
                      onChange={(e) =>
                        updatePreset({ maxBatchItems: Number(e.target.value) || 6 })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">每批字符上限</label>
                    <input
                      type="number"
                      min="200"
                      max="12000"
                      step="100"
                      value={selectedPreset.maxBatchChars}
                      onChange={(e) =>
                        updatePreset({ maxBatchChars: Number(e.target.value) || 1200 })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                {/* Test Connection */}
                <div className="pt-2 flex items-center gap-3">
                  <button
                    type="button"
                    disabled={testing}
                    onClick={() => void handleTestEngine()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white disabled:opacity-50"
                  >
                    {testing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    测试连接
                  </button>
                  {testResult && (
                    <div
                      className={`flex items-center gap-1.5 text-xs ${
                        testResult.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0" />
                      )}
                      <span className="break-all">{testResult.message}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 2: Prompts & Glossary */}
        {section === 'prompts' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Prompt 模板与术语表</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                自定义 AI 翻译风格与专业术语强制映射（仅在批次文本命中术语时按需注入，节省 Token）。
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">当前 Prompt 模板</label>
                <div className="flex gap-2">
                  <select
                    value={config.activePromptId}
                    onChange={(e) =>
                      void persist({ ...config, activePromptId: e.target.value })
                    }
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {config.prompts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const id = `prompt-${Date.now()}`;
                      const nextPrompt = {
                        ...activePrompt,
                        id,
                        name: `${activePrompt.name} (自定义)`,
                        builtin: false,
                      };
                      void persist({
                        ...config,
                        prompts: [...config.prompts, nextPrompt],
                        activePromptId: id,
                      });
                    }}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    + 复制新建
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">System Prompt</label>
                <textarea
                  rows={3}
                  value={activePrompt.systemPrompt}
                  onChange={(e) => {
                    const updated = config.prompts.map((p) =>
                      p.id === activePrompt.id ? { ...p, systemPrompt: e.target.value } : p
                    );
                    void persist({ ...config, prompts: updated });
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  User Prompt Template（可用变量: {'{{pageTitle}}'}, {'{{glossarySection}}'}, {'{{targetLang}}'}）
                </label>
                <textarea
                  rows={3}
                  value={activePrompt.userPromptTemplate}
                  onChange={(e) => {
                    const updated = config.prompts.map((p) =>
                      p.id === activePrompt.id
                        ? { ...p, userPromptTemplate: e.target.value }
                        : p
                    );
                    void persist({ ...config, prompts: updated });
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Glossary */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  专业术语表（{config.glossary.length} 条）
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    void persist({
                      ...config,
                      glossary: [
                        ...config.glossary,
                        {
                          id: `g-${Date.now()}`,
                          source: '',
                          target: '',
                          caseSensitive: false,
                          enabled: true,
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 dark:hover:bg-blue-500"
                >
                  <Plus className="h-3.5 w-3.5" /> 添加术语
                </button>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto">
                {config.glossary.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={entry.enabled}
                      onChange={(e) => {
                        const glossary = config.glossary.map((g) =>
                          g.id === entry.id ? { ...g, enabled: e.target.checked } : g
                        );
                        void persist({ ...config, glossary });
                      }}
                    />
                    <input
                      type="text"
                      placeholder="原文 (如: Hydration)"
                      value={entry.source}
                      onChange={(e) => {
                        const glossary = config.glossary.map((g) =>
                          g.id === entry.id ? { ...g, source: e.target.value } : g
                        );
                        void persist({ ...config, glossary });
                      }}
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <span className="text-slate-400 dark:text-slate-500">→</span>
                    <input
                      type="text"
                      placeholder="译文 (如: 水合)"
                      value={entry.target}
                      onChange={(e) => {
                        const glossary = config.glossary.map((g) =>
                          g.id === entry.id ? { ...g, target: e.target.value } : g
                        );
                        void persist({ ...config, glossary });
                      }}
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void persist({
                          ...config,
                          glossary: config.glossary.filter((g) => g.id !== entry.id),
                        });
                      }}
                      className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <label className="block text-xs text-slate-500 dark:text-slate-400">
                  批量导入（每行一条，格式：原文=译文）
                </label>
                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    placeholder={'Serverless=无服务器\nRate Limiting=限流'}
                    value={bulkGlossaryText}
                    onChange={(e) => setBulkGlossaryText(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white p-2 text-xs font-mono text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={handleBulkGlossaryImport}
                    className="rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    导入
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 3: Display */}
        {section === 'display' && (() => {
          const lightAppearance = resolveTranslationAppearance(config.display, false);
          const darkAppearance = resolveTranslationAppearance(config.display, true);
          const buildPreviewStyle = (appearance: typeof lightAppearance): React.CSSProperties => ({
            color: appearance.textColor,
            fontFamily: appearance.fontFamilyCss,
            fontSize: `${14 * config.display.fontScale}px`,
            opacity: config.display.style === 'dimmed' ? 0.96 : 1,
            borderBottom:
              config.display.style === 'underline'
                ? `1.5px dashed ${appearance.accentColor}`
                : undefined,
            borderLeft:
              config.display.style === 'blockquote'
                ? `3px solid ${appearance.accentColor}`
                : undefined,
            paddingLeft: config.display.style === 'blockquote' ? '10px' : undefined,
            background:
              config.display.style === 'highlight'
                ? `${appearance.accentColor}1f`
                : undefined,
            padding: config.display.style === 'highlight' ? '4px 8px' : undefined,
            borderRadius: config.display.style === 'highlight' ? '6px' : undefined,
            filter: config.display.style === 'blur-learning' ? 'blur(4px)' : undefined,
          });

          return (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">外观与显示样式</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  通过独立译文色彩与字体清晰区分原文和译文；支持浅色/深色网页自动高对比适配。
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-6">
                {/* Translation Scope */}
                <div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">默认网页翻译范围</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          id: 'smart',
                          name: '智能正文（推荐）',
                          desc: '聚焦文章正文与正文区卡片，自动跳过侧边菜单防止布局错位',
                        },
                        {
                          id: 'full',
                          name: '全页（含菜单 / 侧栏 / 卡片）',
                          desc: '连同导航菜单、侧边栏、按钮与独立卡片一并翻译（适合仪表盘与控制台）',
                        },
                      ] as Array<{ id: TranslationScope; name: string; desc: string }>
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          void persist({
                            ...config,
                            display: { ...config.display, scope: item.id },
                          })
                        }
                        className={`text-left p-3 rounded-xl border transition ${
                          config.display.scope === item.id
                            ? 'border-blue-500 bg-blue-50/70 dark:border-blue-500/80 dark:bg-blue-950/40'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Style Cards */}
                <div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">排版样式</div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {(
                      [
                        { id: 'dimmed', name: '清新配色（默认）', desc: '独立译文色 + 字体，耐读不刺眼' },
                        { id: 'underline', name: '虚线下划线', desc: '清晰分隔原文与译文' },
                        { id: 'blockquote', name: '左侧竖线引用', desc: '结构感强，适合长文' },
                        { id: 'highlight', name: '浅色背景高亮', desc: '快速扫读重点译文' },
                        { id: 'blur-learning', name: '模糊学习模式', desc: '平时模糊，悬停显字练阅读' },
                      ] as Array<{ id: DisplayStyle; name: string; desc: string }>
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          void persist({
                            ...config,
                            display: { ...config.display, style: item.id },
                          })
                        }
                        className={`text-left p-3 rounded-xl border transition ${
                          config.display.style === item.id
                            ? 'border-blue-500 bg-blue-50/70 dark:border-blue-500/80 dark:bg-blue-950/40'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Color Presets */}
                <div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    译文配色方案（浅色/深色网页自动适配）
                  </div>
                  <div className="grid grid-cols-3 md:grid-cols-6 gap-2.5">
                    {(Object.values(COLOR_PRESETS)).map((preset) => {
                      const active = config.display.colorPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            void persist({
                              ...config,
                              display: {
                                ...config.display,
                                colorPreset: preset.id,
                                accentColor: preset.light,
                              },
                            })
                          }
                          className={`flex flex-col items-center gap-1.5 p-2.5 rounded-xl border text-xs transition ${
                            active
                              ? 'border-blue-500 bg-blue-50/70 font-semibold text-slate-900 dark:border-blue-500/80 dark:bg-blue-950/40 dark:text-slate-100'
                              : 'border-slate-200 hover:bg-slate-50 text-slate-700 dark:border-slate-700 dark:hover:bg-slate-800/70 dark:text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-1">
                            <span
                              className="h-4 w-4 rounded-full border border-slate-200 dark:border-slate-600"
                              style={{ backgroundColor: preset.light }}
                              title={`浅色网页: ${preset.light}`}
                            />
                            <span
                              className="h-4 w-4 rounded-full border border-slate-700 dark:border-slate-500"
                              style={{ backgroundColor: preset.dark }}
                              title={`深色网页: ${preset.dark}`}
                            />
                          </div>
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() =>
                        void persist({
                          ...config,
                          display: { ...config.display, colorPreset: 'custom' },
                        })
                      }
                      className={`flex flex-col items-center gap-1.5 p-2.5 rounded-xl border text-xs transition ${
                        config.display.colorPreset === 'custom'
                          ? 'border-blue-500 bg-blue-50/70 font-semibold text-slate-900 dark:border-blue-500/80 dark:bg-blue-950/40 dark:text-slate-100'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-700 dark:border-slate-700 dark:hover:bg-slate-800/70 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className="h-4 w-8 rounded-full border border-slate-300 dark:border-slate-600"
                        style={{
                          background: `linear-gradient(90deg, ${config.display.customTextColor} 50%, ${darkAppearance.darkTextColor} 50%)`,
                        }}
                      />
                      <span>自定义</span>
                    </button>
                  </div>

                  {config.display.colorPreset === 'custom' && (
                    <div className="mt-3 flex items-center gap-3 text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200 dark:text-slate-300 dark:bg-slate-800/70 dark:border-slate-700">
                      <label className="font-medium">浅色网页译文颜色：</label>
                      <input
                        type="color"
                        value={config.display.customTextColor}
                        onChange={(e) =>
                          void persist({
                            ...config,
                            display: {
                              ...config.display,
                              colorPreset: 'custom' as ColorPresetId,
                              customTextColor: e.target.value,
                              accentColor: e.target.value,
                            },
                          })
                        }
                        className="h-8 w-14 rounded border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent"
                      />
                      <span className="font-mono text-slate-500 dark:text-slate-300">
                        {config.display.customTextColor}
                      </span>
                      <span className="text-slate-400 dark:text-slate-400">
                        （深色网页将自动提亮为{' '}
                        <span className="font-mono">{darkAppearance.darkTextColor}</span>）
                      </span>
                    </div>
                  )}
                </div>

                {/* Font Family & Font Scale */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      译文字体
                    </label>
                    <select
                      value={config.display.fontFamily}
                      onChange={(e) =>
                        void persist({
                          ...config,
                          display: {
                            ...config.display,
                            fontFamily: e.target.value as TranslationFontFamily,
                          },
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {Object.values(FONT_FAMILY_PRESETS).map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      译文字号缩放（{config.display.fontScale.toFixed(2)}x）
                    </label>
                    <input
                      type="range"
                      min="0.82"
                      max="1.2"
                      step="0.02"
                      value={config.display.fontScale}
                      onChange={(e) =>
                        void persist({
                          ...config,
                          display: { ...config.display, fontScale: Number(e.target.value) },
                        })
                      }
                      className="w-full mt-2"
                    />
                  </div>
                </div>

                {/* Live Previews: Light Page + Dark Page + YouTube */}
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400 mb-1.5">
                        浅色网页双语预览
                      </div>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        React Server Components allow rendering UI on the server without extra bundle JS.
                      </p>
                      <p className="leading-relaxed transition-all" style={buildPreviewStyle(lightAppearance)}>
                        React 服务端组件允许在服务端渲染 UI，而无需发送额外的客户端打包体积。
                      </p>
                    </div>

                    <div className="rounded-xl bg-[#0d1117] border border-slate-800 p-4 space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                        深色网页双语预览（如 GitHub / X Dark）
                      </div>
                      <p className="text-sm text-slate-200 leading-relaxed">
                        React Server Components allow rendering UI on the server without extra bundle JS.
                      </p>
                      <p className="leading-relaxed transition-all" style={buildPreviewStyle(darkAppearance)}>
                        React 服务端组件允许在服务端渲染 UI，而无需发送额外的客户端打包体积。
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-900 border border-slate-800 px-4 py-3 text-center space-y-1">
                    <div className="text-[11px] text-slate-400">YouTube 双语字幕预览</div>
                    <div className="text-sm font-semibold text-slate-100">
                      Welcome back, today we are building a Chrome extension from scratch.
                    </div>
                    <div
                      className="text-xs font-medium"
                      style={{
                        color: lightAppearance.ytTransColor,
                        fontFamily: lightAppearance.fontFamilyCss,
                      }}
                    >
                      欢迎回来，今天我们将从零开始构建一个 Chrome 扩展。
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Section 4: Interactions & YouTube */}
        {section === 'interactions' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">交互方式与 YouTube 字幕</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">日常主要通过扩展栏图标点击控制；这里可开关划词、输入框三连空格与 YouTube 字幕。</p>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              {/* Selection Popup */}
              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">划词翻译与 AI 语境卡片</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">选中文本后先显示小图标，点击展开译文与 AI 语境解析</div>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={config.interactions.selectionPopup.showMiniIcon}
                      onChange={(e) =>
                        void persist({
                          ...config,
                          interactions: {
                            ...config.interactions,
                            selectionPopup: {
                              ...config.interactions.selectionPopup,
                              showMiniIcon: e.target.checked,
                            },
                          },
                        })
                      }
                    />
                    先出小图标
                  </label>
                  <input
                    type="checkbox"
                    checked={config.interactions.selectionPopup.enabled}
                    onChange={(e) =>
                      void persist({
                        ...config,
                        interactions: {
                          ...config.interactions,
                          selectionPopup: {
                            ...config.interactions.selectionPopup,
                            enabled: e.target.checked,
                          },
                        },
                      })
                    }
                    className="h-4 w-4"
                  />
                </div>
              </div>

              {/* Input Triple Space */}
              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">输入框三连空格翻译</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">在任意输入框输入中文后连按三下空格，原地替换为目标外语</div>
                </div>
                <div className="flex items-center gap-3">
                  <select
                    value={config.interactions.inputTranslate.targetLang}
                    onChange={(e) =>
                      void persist({
                        ...config,
                        interactions: {
                          ...config.interactions,
                          inputTranslate: {
                            ...config.interactions.inputTranslate,
                            targetLang: e.target.value,
                          },
                        },
                      })
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        目标：{l.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="checkbox"
                    checked={config.interactions.inputTranslate.enabled}
                    onChange={(e) =>
                      void persist({
                        ...config,
                        interactions: {
                          ...config.interactions,
                          inputTranslate: {
                            ...config.interactions.inputTranslate,
                            enabled: e.target.checked,
                          },
                        },
                      })
                    }
                    className="h-4 w-4"
                  />
                </div>
              </div>

              {/* YouTube Subtitles */}
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">YouTube 视频双语字幕</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">支持自动断点合句、全屏叠加显示、滑动窗口预翻译与本地缓存</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.interactions.youtubeSubtitles.enabled}
                    onChange={(e) =>
                      void persist({
                        ...config,
                        interactions: {
                          ...config.interactions,
                          youtubeSubtitles: {
                            ...config.interactions.youtubeSubtitles,
                            enabled: e.target.checked,
                          },
                        },
                      })
                    }
                    className="h-4 w-4"
                  />
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-1">
                  <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={config.interactions.youtubeSubtitles.autoEnable}
                      onChange={(e) =>
                        void persist({
                          ...config,
                          interactions: {
                            ...config.interactions,
                            youtubeSubtitles: {
                              ...config.interactions.youtubeSubtitles,
                              autoEnable: e.target.checked,
                            },
                          },
                        })
                      }
                    />
                    打开视频自动开启
                  </label>
                  <select
                    value={config.interactions.youtubeSubtitles.displayMode}
                    onChange={(e) =>
                      void persist({
                        ...config,
                        interactions: {
                          ...config.interactions,
                          youtubeSubtitles: {
                            ...config.interactions.youtubeSubtitles,
                            displayMode: e.target.value as 'bilingual' | 'translated-only',
                          },
                        },
                      })
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="bilingual">双语字幕</option>
                    <option value="translated-only">仅译文字幕</option>
                  </select>
                  <select
                    value={config.interactions.youtubeSubtitles.order}
                    onChange={(e) =>
                      void persist({
                        ...config,
                        interactions: {
                          ...config.interactions,
                          youtubeSubtitles: {
                            ...config.interactions.youtubeSubtitles,
                            order: e.target.value as 'source-first' | 'translation-first',
                          },
                        },
                      })
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="source-first">原文在上 / 译文在下</option>
                    <option value="translation-first">译文在上 / 原文在下</option>
                  </select>
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <span>字号 {config.interactions.youtubeSubtitles.fontSize}px</span>
                    <input
                      type="range"
                      min="14"
                      max="28"
                      value={config.interactions.youtubeSubtitles.fontSize}
                      onChange={(e) =>
                        void persist({
                          ...config,
                          interactions: {
                            ...config.interactions,
                            youtubeSubtitles: {
                              ...config.interactions.youtubeSubtitles,
                              fontSize: Number(e.target.value),
                            },
                          },
                        })
                      }
                      className="w-20"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 5: Site Rules */}
        {section === 'sites' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">站点与域名规则</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                已内置 GitHub、X/Twitter、Reddit、Hacker News、Substack、Medium、MDN、Wikipedia、arXiv 精细规则；这里可管理域名黑白名单与自定义规则。
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Auto Translate Domains */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">自动翻译域名</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="如 news.ycombinator.com"
                    value={newAutoDomain}
                    onChange={(e) => setNewAutoDomain(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const d = newAutoDomain.trim().toLowerCase();
                      if (!d) return;
                      void persist({
                        ...config,
                        domainRules: {
                          ...config.domainRules,
                          autoTranslateDomains: Array.from(
                            new Set([...config.domainRules.autoTranslateDomains, d])
                          ),
                        },
                      });
                      setNewAutoDomain('');
                    }}
                    className="rounded-lg bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 px-3 py-1.5 text-xs text-white"
                  >
                    添加
                  </button>
                </div>
                <div className="space-y-1">
                  {config.domainRules.autoTranslateDomains.map((d) => (
                    <div
                      key={d}
                      className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1.5 rounded-lg"
                    >
                      <span>{d}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void persist({
                            ...config,
                            domainRules: {
                              ...config.domainRules,
                              autoTranslateDomains: config.domainRules.autoTranslateDomains.filter(
                                (x) => x !== d
                              ),
                            },
                          })
                        }
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Never Translate Domains */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">永不自动翻译域名</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="如 localhost 或 internal.corp"
                    value={newNeverDomain}
                    onChange={(e) => setNewNeverDomain(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const d = newNeverDomain.trim().toLowerCase();
                      if (!d) return;
                      void persist({
                        ...config,
                        domainRules: {
                          ...config.domainRules,
                          neverTranslateDomains: Array.from(
                            new Set([...config.domainRules.neverTranslateDomains, d])
                          ),
                        },
                      });
                      setNewNeverDomain('');
                    }}
                    className="rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 px-3 py-1.5 text-xs text-white"
                  >
                    添加
                  </button>
                </div>
                <div className="space-y-1">
                  {config.domainRules.neverTranslateDomains.map((d) => (
                    <div
                      key={d}
                      className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1.5 rounded-lg"
                    >
                      <span>{d}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void persist({
                            ...config,
                            domainRules: {
                              ...config.domainRules,
                              neverTranslateDomains: config.domainRules.neverTranslateDomains.filter(
                                (x) => x !== d
                              ),
                            },
                          })
                        }
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Custom CSS Site Rules */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">自定义站点 CSS 选择器规则</div>
                <button
                  type="button"
                  onClick={() => {
                    const rule: SiteRule = {
                      id: `site-${Date.now()}`,
                      name: '自定义站点',
                      hostnamePattern: 'example.com',
                      includeSelectors: ['article p', 'article h1'],
                      excludeSelectors: ['pre', 'code'],
                      enabled: true,
                    };
                    void persist({
                      ...config,
                      domainRules: {
                        ...config.domainRules,
                        customSiteRules: [...config.domainRules.customSiteRules, rule],
                      },
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 px-3 py-1.5 text-xs text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> 新增规则
                </button>
              </div>
              {config.domainRules.customSiteRules.map((rule) => (
                <div key={rule.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) => {
                        const next = config.domainRules.customSiteRules.map((r) =>
                          r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                        );
                        void persist({
                          ...config,
                          domainRules: { ...config.domainRules, customSiteRules: next },
                        });
                      }}
                    />
                    <input
                      type="text"
                      value={rule.name}
                      onChange={(e) => {
                        const next = config.domainRules.customSiteRules.map((r) =>
                          r.id === rule.id ? { ...r, name: e.target.value } : r
                        );
                        void persist({
                          ...config,
                          domainRules: { ...config.domainRules, customSiteRules: next },
                        });
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-1 w-36 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={rule.hostnamePattern}
                      placeholder="*.example.com"
                      onChange={(e) => {
                        const next = config.domainRules.customSiteRules.map((r) =>
                          r.id === rule.id ? { ...r, hostnamePattern: e.target.value } : r
                        );
                        void persist({
                          ...config,
                          domainRules: { ...config.domainRules, customSiteRules: next },
                        });
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-1 flex-1 font-mono text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = config.domainRules.customSiteRules.filter(
                          (r) => r.id !== rule.id
                        );
                        void persist({
                          ...config,
                          domainRules: { ...config.domainRules, customSiteRules: next },
                        });
                      }}
                      className="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                    >
                      删除
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={rule.includeSelectors.join(', ')}
                      placeholder="包含选择器 (逗号分隔)"
                      onChange={(e) => {
                        const next = config.domainRules.customSiteRules.map((r) =>
                          r.id === rule.id
                            ? {
                                ...r,
                                includeSelectors: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              }
                            : r
                        );
                        void persist({
                          ...config,
                          domainRules: { ...config.domainRules, customSiteRules: next },
                        });
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <input
                      type="text"
                      value={rule.excludeSelectors.join(', ')}
                      placeholder="排除选择器 (逗号分隔)"
                      onChange={(e) => {
                        const next = config.domainRules.customSiteRules.map((r) =>
                          r.id === rule.id
                            ? {
                                ...r,
                                excludeSelectors: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              }
                            : r
                        );
                        void persist({
                          ...config,
                          domainRules: { ...config.domainRules, customSiteRules: next },
                        });
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Section 6: Cache & Backup */}
        {section === 'backup' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">本地缓存与 JSON 备份</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                所有翻译结果缓存于浏览器 IndexedDB（最多 10,000 条、30 天自动淘汰）；所有配置可一键导出导入。
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">IndexedDB 本地翻译缓存</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  当前缓存：{cacheStats.count} 条记录（约{' '}
                  {(cacheStats.estimatedBytes / 1024).toFixed(1)} KB）
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  void chrome.runtime
                    .sendMessage({ type: 'CACHE_CLEAR' } satisfies BackgroundRequest)
                    .then(() => loadCacheStats())
                    .catch(() => {});
                }}
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
              >
                清空所有缓存
              </button>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">配置导出与导入</div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={redactOnExport}
                  onChange={(e) => setRedactOnExport(e.target.checked)}
                />
                脱敏导出（默认推荐：移除所有 API Key，仅保留模型名称、Base URL、Prompt、术语表与规则）
              </label>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  <Download className="h-4 w-4" />
                  导出 JSON 配置
                </button>

                <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer">
                  <Upload className="h-4 w-4" />
                  导入 JSON 配置
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleImportFile(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
        </div>
      </main>
    </div>
  );
};
