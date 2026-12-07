import { BatchScheduler } from '../dom/batchScheduler';
import { extractTranslatableBlocks, type ExtractedBlock } from '../dom/extractor';
import { ViewportAndDomObserver } from '../dom/observer';
import {
  applyDisplaySettingsVars,
  createLoadingPlaceholder,
  renderTranslationError,
  renderTranslationResult,
  restoreAllTranslations,
  updateRenderedDisplaySettings,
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

  constructor(
    private getConfig: () => AppConfig,
    private onContextInvalidated?: () => void
  ) {}

  init(): void {
    this.lastUrl = window.location.href;
    applyDisplaySettingsVars(this.getConfig().display);
    this.maybeAutoTranslate();
  }

  subscribeStatus(listener: (status: PageStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => this.statusListeners.delete(listener);
  }

  getStatus(): PageStatus {
    return {
      state: this.state,
      displayMode: this.getConfig().display.mode,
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
    const cfg = this.getConfig();
    updateRenderedDisplaySettings(this.renderedRefs, {
      ...cfg.display,
      mode,
    });
    this.emitStatus();
  }

  setScope(scope: TranslationScope): void {
    this.scopeOverride = scope;
    if (this.state === 'idle') return;
    if (scope === 'full') {
      this.scanAndObserve(document);
    } else {
      this.retranslate();
    }
  }

  onConfigChanged(nextConfig: AppConfig): void {
    this.scopeOverride = null;
    updateRenderedDisplaySettings(this.renderedRefs, nextConfig.display);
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
    const cfg = this.getConfig();
    const preset = getActivePreset(cfg);
    applyDisplaySettingsVars(cfg.display);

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
      getPageContext: () => ({
        title: document.title,
        url: window.location.href,
        description:
          document.querySelector('meta[name="description"]')?.getAttribute('content') ?? undefined,
      }),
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

    this.observer = new ViewportAndDomObserver(() => {
      if (this.state !== 'idle') {
        this.scanAndObserve(document);
      }
    });
    this.observer.start();
    this.scanAndObserve(document);
  }

  private scanAndObserve(root: ParentNode): void {
    const cfg = this.getConfig();
    const activeScope = this.scopeOverride ?? cfg.display.scope;
    const blocks = extractTranslatableBlocks(
      root,
      cfg.targetLang,
      cfg.domainRules.customSiteRules,
      activeScope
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
    const ref = createLoadingPlaceholder(
      block.element,
      block.serialized,
      cfg.display,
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
          renderTranslationResult(ref, translatedText, this.getConfig().display);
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
    restoreAllTranslations();
    this.emitStatus();
  }

  dispose(): void {
    this.restore();
    this.statusListeners.clear();
  }
}
