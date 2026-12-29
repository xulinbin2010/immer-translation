import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import {
  BookOpen,
  ExternalLink,
  RefreshCw,
  X,
} from 'lucide-react';
import { extractArticleForReader, type ExtractedArticle } from '../reader/articleExtractor';
import { READER_SHADOW_CSS } from '../reader/readerStyles';
import { updateConfig } from '../storage/configStore';
import type {
  AppConfig,
  ReaderFontSize,
  ReaderSettings,
  ReaderTheme,
  ReaderWidth,
} from '../types/config';
import type { PageStatus, ReaderModeStatus } from '../types/translation';
import { usePrefersDark } from '../utils/usePrefersDark';
import { PageTranslateController } from './pageTranslate';

type ReaderViewMode = 'original' | 'bilingual' | 'translated-only';

interface ReaderOverlayProps {
  article: ExtractedArticle;
  initialConfig: AppConfig;
  getLatestConfig: () => AppConfig;
  subscribeAppConfig: (listener: (cfg: AppConfig) => void) => () => void;
  onStatusChange: (status: ReaderModeStatus) => void;
  onClose: () => void;
  onContextInvalidated?: () => void;
}

const THEME_OPTIONS: Array<{
  id: ReaderTheme;
  label: string;
  bg: string;
  text: string;
  badge?: string;
}> = [
  { id: 'auto', label: '跟随系统', bg: 'linear-gradient(135deg, #ffffff 50%, #1e293b 50%)', text: '#2563eb', badge: 'A' },
  { id: 'light', label: '浅白纸张', bg: '#ffffff', text: '#0f172a' },
  { id: 'sepia', label: '护眼米黄', bg: '#f6f0e4', text: '#5b4636' },
  { id: 'dark', label: '夜间深色', bg: '#161b26', text: '#e2e8f0' },
];

const FONT_SIZE_OPTIONS: Array<{ id: ReaderFontSize; label: string; title: string }> = [
  { id: 'sm', label: 'A-', title: '小字号' },
  { id: 'md', label: 'A', title: '标准字号' },
  { id: 'lg', label: 'A+', title: '大字号' },
];

const WIDTH_OPTIONS: Array<{ id: ReaderWidth; label: string; title: string }> = [
  { id: 'narrow', label: '窄', title: '窄版宽 (640px)' },
  { id: 'medium', label: '中', title: '标准版宽 (760px)' },
  { id: 'wide', label: '宽', title: '宽版宽 (920px)' },
];

const ReaderOverlayApp: React.FC<ReaderOverlayProps> = ({
  article,
  initialConfig,
  getLatestConfig,
  subscribeAppConfig,
  onStatusChange,
  onClose,
  onContextInvalidated,
}) => {
  const [config, setConfig] = useState<AppConfig>(initialConfig);
  const [viewMode, setViewMode] = useState<ReaderViewMode>('bilingual');
  const [pageStatus, setPageStatus] = useState<PageStatus>({
    state: 'idle',
    displayMode: 'bilingual',
    translatedCount: 0,
    cachedCount: 0,
    failedCount: 0,
    hostname: window.location.hostname,
  });

  const prefersDark = usePrefersDark();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const articleRootRef = useRef<HTMLElement | null>(null);
  const contentContainerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<PageTranslateController | null>(null);

  const resolvedTheme: 'light' | 'sepia' | 'dark' = useMemo(() => {
    if (config.reader.theme === 'auto') {
      return prefersDark ? 'dark' : 'light';
    }
    return config.reader.theme;
  }, [config.reader.theme, prefersDark]);

  const isDarkTheme = resolvedTheme === 'dark';
  const isDarkRef = useRef(isDarkTheme);
  isDarkRef.current = isDarkTheme;

  // Populate sanitized article HTML once when article changes
  useEffect(() => {
    if (contentContainerRef.current) {
      contentContainerRef.current.innerHTML = article.contentHtml;
    }
  }, [article.contentHtml]);

  // Subscribe to global config changes
  useEffect(() => {
    return subscribeAppConfig((next) => {
      setConfig(next);
      controllerRef.current?.onConfigChanged(next);
    });
  }, [subscribeAppConfig]);

  // Mount isolated PageTranslateController for the Reader article and auto-start bilingual translation
  useEffect(() => {
    const controller = new PageTranslateController(getLatestConfig, onContextInvalidated, {
      getRootContainer: () => articleRootRef.current,
      getScrollRoot: () => scrollRef.current,
      ignoreSiteRules: true,
      watchMutations: false,
      autoTranslate: false,
      isolateDisplayMode: true,
      getDisplayVarsOptions: () => ({
        targetEl: overlayRef.current ?? undefined,
        forceDark: isDarkRef.current,
      }),
      getPageContext: () => ({
        title: article.title,
        url: article.url,
        description: article.excerpt,
      }),
    });

    controllerRef.current = controller;
    const unsub = controller.subscribeStatus((status) => {
      setPageStatus(status);
      onStatusChange({
        open: true,
        title: article.title,
        state: status.state,
        translatedCount: status.translatedCount,
        cachedCount: status.cachedCount,
        failedCount: status.failedCount,
      });
    });

    controller.init();
    controller.setDisplayMode('bilingual');
    controller.startTranslation();

    return () => {
      unsub();
      controller.dispose();
      controllerRef.current = null;
    };
  }, [article, getLatestConfig, onContextInvalidated, onStatusChange]);

  // Refresh CSS vars whenever paper theme or display settings change
  useEffect(() => {
    controllerRef.current?.refreshDisplayVars();
  }, [resolvedTheme, config.display]);

  const handleViewModeChange = (next: ReaderViewMode) => {
    setViewMode(next);
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    if (next === 'original') {
      ctrl.restore();
      return;
    }

    const displayMode = next === 'translated-only' ? 'translated-only' : 'bilingual';
    ctrl.setDisplayMode(displayMode);
    if (ctrl.getStatus().state === 'idle') {
      ctrl.startTranslation();
    }
  };

  const handleRetranslate = () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (viewMode === 'original') {
      setViewMode('bilingual');
      ctrl.setDisplayMode('bilingual');
      ctrl.startTranslation();
    } else {
      ctrl.retranslate();
    }
  };

  const updateReaderPref = (patch: Partial<ReaderSettings>) => {
    setConfig((prev) => ({
      ...prev,
      reader: { ...prev.reader, ...patch },
    }));
    void updateConfig((draft) => ({
      ...draft,
      reader: { ...draft.reader, ...patch },
    })).catch(() => {});
  };

  const statusLabel =
    viewMode === 'original'
      ? '原文模式'
      : pageStatus.state === 'translating'
        ? `翻译中… (${pageStatus.translatedCount})`
        : pageStatus.translatedCount > 0
          ? `已译 ${pageStatus.translatedCount} 段`
          : '已就绪';

  return (
    <div
      ref={overlayRef}
      className="itr-overlay"
      data-theme={resolvedTheme}
      data-font-size={config.reader.fontSize}
      data-width={config.reader.width}
    >
      {/* Sticky Reader Toolbar */}
      <header className="itr-toolbar">
        <div className="itr-toolbar-left">
          <div className="itr-brand">
            <span className="itr-brand-badge">
              <BookOpen size={14} />
            </span>
            <span>双语阅读模式</span>
          </div>
          <span className="itr-status-pill">{statusLabel}</span>
        </div>

        <div className="itr-toolbar-center">
          <div className="itr-segmented" role="group" aria-label="显示模式">
            <button
              type="button"
              className="itr-seg-btn"
              data-active={viewMode === 'original'}
              onClick={() => handleViewModeChange('original')}
            >
              原文
            </button>
            <button
              type="button"
              className="itr-seg-btn"
              data-active={viewMode === 'bilingual'}
              onClick={() => handleViewModeChange('bilingual')}
            >
              双语
            </button>
            <button
              type="button"
              className="itr-seg-btn"
              data-active={viewMode === 'translated-only'}
              onClick={() => handleViewModeChange('translated-only')}
            >
              仅译文
            </button>
          </div>
        </div>

        <div className="itr-toolbar-right">
          {/* Paper Theme */}
          <div className="itr-theme-group" role="group" aria-label="阅读主题">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="itr-theme-dot"
                title={t.label}
                aria-label={t.label}
                data-active={config.reader.theme === t.id}
                style={{ background: t.bg, color: t.text }}
                onClick={() => updateReaderPref({ theme: t.id })}
              >
                {t.badge ?? ''}
              </button>
            ))}
          </div>

          <span className="itr-divider" />

          {/* Font Size */}
          <div className="itr-segmented" role="group" aria-label="字号">
            {FONT_SIZE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="itr-seg-btn"
                title={opt.title}
                data-active={config.reader.fontSize === opt.id}
                onClick={() => updateReaderPref({ fontSize: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Column Width */}
          <div className="itr-segmented" role="group" aria-label="版宽">
            {WIDTH_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="itr-seg-btn"
                title={opt.title}
                data-active={config.reader.width === opt.id}
                onClick={() => updateReaderPref({ width: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="itr-divider" />

          <button
            type="button"
            className="itr-icon-btn"
            title="重新翻译"
            onClick={handleRetranslate}
          >
            <RefreshCw size={14} />
          </button>

          <button
            type="button"
            className="itr-close-btn"
            title="退出阅读模式 (Esc)"
            onClick={onClose}
          >
            <X size={14} />
            <span>退出</span>
          </button>
        </div>
      </header>

      {/* Scrollable Article Container */}
      <div ref={scrollRef} className="itr-scroll">
        <article ref={articleRootRef} className="itr-container">
          <div className="itr-header">
            <h1 className="itr-title">{article.title}</h1>
            <div className="itr-meta" data-it-ignore="1">
              {article.byline && <span>{article.byline}</span>}
              {article.siteName && <span>{article.siteName}</span>}
              {article.publishedTime && <span>{article.publishedTime}</span>}
              <span>预计阅读 {article.estimatedMinutes} 分钟</span>
              <a
                href={article.url}
                target="_blank"
                rel="noopener noreferrer"
                className="itr-meta-link"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <span>原文链接</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>

          <div ref={contentContainerRef} className="itr-content" />
        </article>
      </div>
    </div>
  );
};

export interface ReaderModeControllerOptions {
  getConfig: () => AppConfig;
  hasOpenSelectionPopup?: () => boolean;
  onNotify?: (message: string) => void;
  onContextInvalidated?: () => void;
  onStatusChange?: (status: ReaderModeStatus) => void;
}

export class ReaderModeController {
  private hostEl: HTMLElement | null = null;
  private shadowRoot: ShadowRoot | null = null;
  private reactRoot: ReactDOM.Root | null = null;
  private configListeners = new Set<(cfg: AppConfig) => void>();
  private prevHtmlOverflow = '';
  private prevBodyOverflow = '';
  private currentStatus: ReaderModeStatus = {
    open: false,
    state: 'idle',
    translatedCount: 0,
    cachedCount: 0,
    failedCount: 0,
  };

  constructor(private options: ReaderModeControllerOptions) {}

  getStatus(): ReaderModeStatus {
    return { ...this.currentStatus };
  }

  isOpen(): boolean {
    return this.currentStatus.open;
  }

  getActiveSelectionText(): string {
    if (!this.shadowRoot) return '';
    const sel = (
      this.shadowRoot as ShadowRoot & { getSelection?: () => Selection | null }
    ).getSelection?.();
    return sel?.toString().trim() ?? '';
  }

  onConfigChanged(nextConfig: AppConfig): void {
    for (const listener of this.configListeners) {
      listener(nextConfig);
    }
  }

  toggle(): ReaderModeStatus {
    if (this.currentStatus.open) {
      this.close();
    } else {
      this.open();
    }
    return this.getStatus();
  }

  open(): boolean {
    if (this.currentStatus.open) return true;

    const article = extractArticleForReader(document);
    if (!article) {
      this.options.onNotify?.('当前页面未识别到适合阅读模式的正文内容');
      return false;
    }

    const host = document.createElement('immer-translate-reader');
    host.setAttribute('data-it-reader', '1');
    const shadow = host.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = READER_SHADOW_CSS;
    shadow.appendChild(styleEl);

    const mountEl = document.createElement('div');
    shadow.appendChild(mountEl);

    // Lock underlying host scroll cleanly
    this.prevHtmlOverflow = document.documentElement.style.overflow;
    this.prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    document.documentElement.appendChild(host);

    const root = ReactDOM.createRoot(mountEl);
    this.hostEl = host;
    this.shadowRoot = shadow;
    this.reactRoot = root;

    this.currentStatus = {
      open: true,
      title: article.title,
      state: 'translating',
      translatedCount: 0,
      cachedCount: 0,
      failedCount: 0,
    };
    this.options.onStatusChange?.(this.getStatus());

    window.addEventListener('keydown', this.handleKeyDown);

    const subscribeAppConfig = (listener: (cfg: AppConfig) => void) => {
      this.configListeners.add(listener);
      return () => {
        this.configListeners.delete(listener);
      };
    };

    root.render(
      <ReaderOverlayApp
        article={article}
        initialConfig={this.options.getConfig()}
        getLatestConfig={this.options.getConfig}
        subscribeAppConfig={subscribeAppConfig}
        onStatusChange={(next) => {
          if (!this.currentStatus.open) return;
          this.currentStatus = next;
          this.options.onStatusChange?.(this.getStatus());
        }}
        onClose={() => this.close()}
        onContextInvalidated={this.options.onContextInvalidated}
      />
    );

    return true;
  }

  close(): void {
    if (!this.currentStatus.open) return;
    window.removeEventListener('keydown', this.handleKeyDown);

    this.reactRoot?.unmount();
    this.reactRoot = null;
    this.hostEl?.remove();
    this.hostEl = null;
    this.shadowRoot = null;
    this.configListeners.clear();

    document.documentElement.style.overflow = this.prevHtmlOverflow;
    document.body.style.overflow = this.prevBodyOverflow;

    this.currentStatus = {
      open: false,
      state: 'idle',
      translatedCount: 0,
      cachedCount: 0,
      failedCount: 0,
    };
    this.options.onStatusChange?.(this.getStatus());
  }

  handleUrlChange(): void {
    if (this.currentStatus.open) {
      this.close();
    }
  }

  dispose(): void {
    this.close();
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    // If a selection translation card is open above Reader Mode, let it close first
    if (this.options.hasOpenSelectionPopup?.()) return;
    this.close();
  };
}
