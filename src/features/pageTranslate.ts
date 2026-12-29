import { BatchScheduler } from '../dom/batchScheduler';
import { extractTranslatableBlocks, type ExtractedBlock } from '../dom/extractor';
import { ViewportAndDomObserver } from '../dom/observer';
import {
  mountPlainTextViewIfNeeded,
  unmountPlainTextViewIfNeeded,
} from '../dom/plainTextDocument';
import {
  applyDisplaySettingsVars,
  createLoadingPlaceholder,
  renderTranslationError,
  renderTranslationResult,
  restoreAllTranslations,
  updateRenderedDisplaySettings,
  type DisplayVarsOptions,
  type RenderedBlockRef,
} from '../dom/renderer';
import { getActivePreset } from '../storage/configStore';
import type { AppConfig, DisplayMode, TranslationScope } from '../types/config';
import type {
  BackgroundRequest,
  MessageResponse,
  PageStatus,
  TranslateBatchResponse,
} from '../types/message';
import { matchDomain } from '../utils/domHelpers';
import {
  EXTENSION_RELOAD_MESSAGE,
  isContextInvalidatedError,
  isExtensionContextValid,
} from '../utils/runtimeSafe';

export interface PageTranslateOptions {
  getRootContainer?: () => ParentNode | null;
  getScrollRoot?: () => Element | null;
  ignoreSiteRules?: boolean;
  watchMutations?: boolean;
  autoTranslate?: boolean;
  isolateDisplayMode?: boolean;
  getDisplayVarsOptions?: () => DisplayVarsOptions | undefined;
  getPageContext?: () => { title: string; url: string; description?: string };
}

export class PageTranslateController {
  private state: 'idle' | 'translating' | 'translated' = 'idle';
  private observer: ViewportAndDomObserver | null = null;
  private scheduler: BatchScheduler | null = null;
  private renderedRefs = new Set<RenderedBlockRef>();
  private translatedCount = 0;
  private cachedCount = 0;
  private failedCount = 0;
  private inflightCount = 0;
  private statusListeners = new Set<(status: PageStatus) => void>();
  private lastUrl = '';
  private scopeOverride: TranslationScope | null = null;
  private displayModeOverride: DisplayMode | null = null;

  constructor(
    private getConfig: () => AppConfig,
    private onContextInvalidated?: () => void,
    private options: PageTranslateOptions = {}
  ) {}

  init(): void {
    this.lastUrl = window.location.href;
    applyDisplaySettingsVars(this.getConfig().display, this.options.getDisplayVarsOptions?.());
    if (this.options.autoTranslate !== false) {
      this.maybeAutoTranslate();
    }
  }

  refreshDisplayVars(): void {
    applyDisplaySettingsVars(this.getConfig().display, this.options.getDisplayVarsOptions?.());
  }

  subscribeStatus(listener: (status: PageStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => this.statusListeners.delete(listener);
  }

  getStatus(): PageStatus {
    return {
      state: this.state,
      displayMode: this.displayModeOverride ?? this.getConfig().display.mode,
      translatedCount: this.translatedCount,
      cachedCount: this.cachedCount,
      failedCount: this.failedCount,
      hostname: window.location.hostname,
    };
  }

  private emitStatus(): void {
    const status = this.getStatus();
    for (const cb of this.statusListeners) {
      cb(status);
    }
  }

  maybeAutoTranslate(): void {
    const cfg = this.getConfig();
    const host = window.location.hostname;
    const isNever = cfg.domainRules.neverTranslateDomains.some((d) => matchDomain(host, d));
    if (isNever) return;
    const isAuto = cfg.domainRules.autoTranslateDomains.some((d) => matchDomain(host, d));
    if (isAuto && this.state === 'idle') {
      this.startTranslation();
    }
  }

  handleUrlChange(): void {
    if (window.location.href === this.lastUrl) return;
    this.lastUrl = window.location.href;
    if (this.state !== 'idle') {
      this.restore();
      setTimeout(() => this.maybeAutoTranslate(), 400);
    } else {
      this.maybeAutoTranslate();
    }
  }

  toggle(): void {
    if (this.state === 'idle') {
      this.startTranslation();
    } else {
      this.restore();
    }
  }

  retranslate(): void {
    this.restore();
    this.startTranslation();
  }

  setDisplayMode(mode: DisplayMode): void {
    this.displayModeOverride = mode;
    const cfg = this.getConfig();
    updateRenderedDisplaySettings(
      this.renderedRefs,
      {
        ...cfg.display,
        mode,
      },
      this.options.getDisplayVarsOptions?.()
    );
    this.emitStatus();
  }

  setScope(scope: TranslationScope): void {
    this.scopeOverride = scope;
    if (this.state === 'idle') return;
    if (scope === 'full') {
      const root = this.options.getRootContainer?.() ?? document;
      this.scanAndObserve(root);
    } else {
      this.retranslate();
    }
  }

  onConfigChanged(nextConfig: AppConfig): void {
    this.scopeOverride = null;
    if (!this.options.isolateDisplayMode) {
      this.displayModeOverride = null;
    }
    const effectiveMode = this.displayModeOverride ?? nextConfig.display.mode;
    updateRenderedDisplaySettings(
      this.renderedRefs,
      {
        ...nextConfig.display,
        mode: effectiveMode,
      },
      this.options.getDisplayVarsOptions?.()
    );
    if (this.scheduler) {
      const preset = getActivePreset(nextConfig);
      this.scheduler.updateLimits(preset.maxBatchItems, preset.maxBatchChars);
    }
    this.emitStatus();
  }

  startTranslation(): void {
    if (this.state !== 'idle') return;
    if (!isExtensionContextValid()) {
      this.onContextInvalidated?.();
      return;
    }
    if (!this.options.getRootContainer) {
      mountPlainTextViewIfNeeded(document);
    }
    const rootContainer = this.options.getRootContainer?.() ?? document;
    const cfg = this.getConfig();
    const preset = getActivePreset(cfg);
    applyDisplaySettingsVars(cfg.display, this.options.getDisplayVarsOptions?.());

    this.translatedCount = 0;
    this.cachedCount = 0;
    this.failedCount = 0;
    this.inflightCount = 0;
    this.state = 'translating';
    this.emitStatus();

    this.scheduler = new BatchScheduler({
      maxBatchItems: preset.maxBatchItems,
      maxBatchChars: preset.maxBatchChars,
      debounceMs: 120,
      getPageContext: () =>
        this.options.getPageContext?.() ?? {
          title: document.title,
          url: window.location.href,
          description:
            document.querySelector('meta[name="description"]')?.getAttribute('content') ?? undefined,
        },
      transport: async (items, pageContext) => {
        if (!isExtensionContextValid()) {
          this.restore();
          this.onContextInvalidated?.();
          throw new Error(EXTENSION_RELOAD_MESSAGE);
        }
        const latestCfg = this.getConfig();
        const req: BackgroundRequest = {
          type: 'TRANSLATE_BATCH',
          payload: {
            items,
            pageContext,
            targetLang: latestCfg.targetLang,
            sourceLang: latestCfg.sourceLang,
          },
        };
        try {
          const resp = (await chrome.runtime.sendMessage(
            req
          )) as MessageResponse<TranslateBatchResponse>;
          if (!resp?.ok) {
            throw new Error(resp?.error || 'Background translation failed');
          }
          return resp.data.results;
        } catch (err) {
          if (isContextInvalidatedError(err)) {
            this.restore();
            this.onContextInvalidated?.();
            throw new Error(EXTENSION_RELOAD_MESSAGE);
          }
          throw err;
        }
      },
    });

    this.observer = new ViewportAndDomObserver(
      () => {
        if (this.state !== 'idle') {
          const currentRoot = this.options.getRootContainer?.() ?? document;
          this.scanAndObserve(currentRoot);
        }
      },
      {
        scrollRoot: this.options.getScrollRoot?.() ?? null,
        observeRoot: rootContainer instanceof Node ? rootContainer : document.body,
        watchMutations: this.options.watchMutations,
      }
    );
    this.observer.start();
    this.scanAndObserve(rootContainer);
  }

  private scanAndObserve(root: ParentNode): void {
    const cfg = this.getConfig();
    const activeScope = this.scopeOverride ?? cfg.display.scope;
    const blocks = extractTranslatableBlocks(
      root,
      cfg.targetLang,
      cfg.domainRules.customSiteRules,
      activeScope,
      { ignoreSiteRules: this.options.ignoreSiteRules }
    );

    if (blocks.length === 0 && this.inflightCount === 0 && this.renderedRefs.size === 0) {
      this.state = 'translated';
      this.emitStatus();
      return;
    }

    for (const block of blocks) {
      block.element.setAttribute('data-it-state', 'queued');
      this.observer?.observeElement(block.element, () => {
        this.translateBlock(block);
      });
    }
  }

  private translateBlock(block: ExtractedBlock): void {
    if (this.state === 'idle' || !this.scheduler) return;
    const cfg = this.getConfig();
    const displayWithMode = {
      ...cfg.display,
      mode: this.displayModeOverride ?? cfg.display.mode,
    };
    const ref = createLoadingPlaceholder(
      block.element,
      block.serialized,
      displayWithMode,
      block.inlineMode
    );
    this.renderedRefs.add(ref);
    this.inflightCount++;
    this.state = 'translating';
    this.emitStatus();

    const dispatch = () => {
      this.scheduler?.enqueue(
        block.serialized.text,
        (translatedText, cached) => {
          this.inflightCount = Math.max(0, this.inflightCount - 1);
          if (this.state === 'idle') return;
          this.translatedCount++;
          if (cached) this.cachedCount++;
          const latestDisplay = this.getConfig().display;
          renderTranslationResult(ref, translatedText, {
            ...latestDisplay,
            mode: this.displayModeOverride ?? latestDisplay.mode,
          });
          if (this.inflightCount === 0) {
            this.state = 'translated';
          }
          this.emitStatus();
        },
        (errorMsg) => {
          this.inflightCount = Math.max(0, this.inflightCount - 1);
          if (this.state === 'idle') return;
          this.failedCount++;
          renderTranslationError(ref, errorMsg, () => {
            this.failedCount = Math.max(0, this.failedCount - 1);
            this.translateBlock(block);
          });
          if (this.inflightCount === 0) {
            this.state = 'translated';
          }
          this.emitStatus();
        }
      );
    };

    dispatch();
  }

  restore(): void {
    this.state = 'idle';
    this.observer?.dispose();
    this.observer = null;
    this.scheduler?.dispose();
    this.scheduler = null;
    this.renderedRefs.clear();
    this.translatedCount = 0;
    this.cachedCount = 0;
    this.failedCount = 0;
    this.inflightCount = 0;
    const rootContainer = this.options.getRootContainer?.() ?? document;
    restoreAllTranslations(rootContainer);
    if (!this.options.getRootContainer) {
      unmountPlainTextViewIfNeeded(document);
    }
    this.emitStatus();
  }

  dispose(): void {
    this.restore();
    this.statusListeners.clear();
  }
}
