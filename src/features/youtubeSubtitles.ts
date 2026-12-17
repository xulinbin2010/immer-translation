import type { AppConfig } from '../types/config';
import type {
  BackgroundRequest,
  MessageResponse,
  TranslateBatchResponse,
  YouTubeSubtitleStatus,
} from '../types/message';
import type { SubtitleCue } from '../types/translation';
import {
  findActiveCueIndex,
  mergeSubtitleCues,
  normalizeLiveCaptionText,
  parseTimedTextPayload,
} from './youtubeSubtitleParser';

const SOURCE = 'immer-translate-yt';
const WINDOW_AHEAD_CUES = 18;
const TRANSLATE_CHUNK_SIZE = 12;
const VOD_FALLBACK_TIMEOUT_MS = 2500;
const LIVE_CC_READY_GRACE_MS = 3000;
const STATUS_HINT_AUTOHIDE_MS = 4000;
const LIVE_TRANSLATE_DEBOUNCE_MS = 450;
const LIVE_TRANSLATE_MAX_WAIT_MS = 1400;
const LIVE_EMPTY_HIDE_MS = 1500;
const LIVE_CACHE_LIMIT = 200;

interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
}

export class YouTubeSubtitlesController {
  private active = false;
  private cues: SubtitleCue[] = [];
  private translations = new Map<string, string>();
  private translatingIds = new Set<string>();
  private hasTracks = false;
  private loading = false;
  private isLiveStream = false;
  private liveDomMode = false;
  private statusHint = '';
  private errorMsg: string | undefined;
  private currentVideoId = '';
  private overlayEl: HTMLElement | null = null;
  private sourceLineEl: HTMLElement | null = null;
  private transLineEl: HTMLElement | null = null;
  private toggleBtn: HTMLButtonElement | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private playerObserver: MutationObserver | null = null;
  private captionObserver: MutationObserver | null = null;
  private observedCaptionTarget: HTMLElement | null = null;
  private liveSourceText = '';
  private liveTransText = '';
  private liveTranslations = new Map<string, string>();
  private liveTranslateSeq = 0;
  private liveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private liveMaxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private liveHideTimer: ReturnType<typeof setTimeout> | null = null;
  private liveCcGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private statusHintHideTimer: ReturnType<typeof setTimeout> | null = null;
  private vodFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private nativeCaptionRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRenderedCueId = '';
  private offsetBottomPx = 64;
  private messageHandler: (e: MessageEvent) => void;
  private navHandler: () => void;
  private dragCleanup: (() => void) | null = null;

  constructor(
    private getConfig: () => AppConfig,
    private onStatusChange?: (status: YouTubeSubtitleStatus) => void
  ) {
    this.messageHandler = (e) => this.handleWindowMessage(e);
    this.navHandler = () => this.handleNavigation();
  }

  start(): void {
    window.addEventListener('message', this.messageHandler);
    window.addEventListener('yt-navigate-finish', this.navHandler);

    this.playerObserver = new MutationObserver(() => {
      this.ensurePlayerUi();
    });
    if (document.body) {
      this.playerObserver.observe(document.body, { childList: true, subtree: true });
    }

    this.handleNavigation();
    this.ensurePlayerUi();
  }

  updateConfig(_config: AppConfig): void {
    this.applyOverlayStyles();
    this.renderCurrentCue();
  }

  getStatus(): YouTubeSubtitleStatus {
    return {
      isYouTubeWatch: this.isWatchPage(),
      active: this.active,
      hasTracks: this.hasTracks || this.cues.length > 0,
      cueCount: this.cues.length,
      loading: this.loading,
      error: this.errorMsg,
    };
  }

  async toggle(): Promise<YouTubeSubtitleStatus> {
    if (!this.getConfig().interactions.youtubeSubtitles.enabled) {
      return this.getStatus();
    }
    this.active = !this.active;
    this.updatePlayerState();
    this.onStatusChange?.(this.getStatus());
    if (this.active) {
      if (this.isLiveStream || this.detectLiveDom()) {
        this.isLiveStream = true;
        this.enterLiveDomMode();
      } else {
        await this.ensureSubtitlesLoaded();
        this.renderCurrentCue();
        void this.prefetchUpcoming();
      }
    } else {
      this.stopLiveDomMode();
      this.clearLoadTimers();
    }
    return this.getStatus();
  }

  dispose(): void {
    window.removeEventListener('message', this.messageHandler);
    window.removeEventListener('yt-navigate-finish', this.navHandler);
    this.playerObserver?.disconnect();
    this.stopLiveDomMode();
    this.clearLoadTimers();
    this.dragCleanup?.();
    this.dragCleanup = null;
    this.detachVideoListeners();
    this.overlayEl?.remove();
    this.toggleBtn?.remove();
    document.getElementById('movie_player')?.classList.remove('it-yt-bilingual-active');
  }

  private isWatchPage(): boolean {
    if (window.location.pathname === '/watch' && new URLSearchParams(window.location.search).has('v')) {
      return true;
    }
    return /^\/live\/[^/]+/.test(window.location.pathname);
  }

  private getVideoId(): string {
    const vParam = new URLSearchParams(window.location.search).get('v');
    if (vParam) return vParam;
    const liveMatch = window.location.pathname.match(/^\/live\/([^/?#]+)/);
    return liveMatch ? liveMatch[1] : '';
  }

  private detectLiveDom(): boolean {
    if (document.querySelector('#movie_player.ytp-live')) return true;
    const liveBadge = document.querySelector<HTMLElement>('#movie_player .ytp-live-badge');
    if (!liveBadge) return false;
    return liveBadge.style.display !== 'none' && liveBadge.offsetParent !== null;
  }

  private getNativeCaptionButton(): HTMLButtonElement | null {
    const player = document.getElementById('movie_player');
    if (player) {
      return player.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    }
    return document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
  }

  private isNativeCaptionButtonAvailable(): boolean {
    const ccBtn = this.getNativeCaptionButton();
    if (!ccBtn) return false;
    if (ccBtn.disabled || ccBtn.getAttribute('aria-disabled') === 'true') return false;
    if (ccBtn.style.display === 'none') return false;
    return true;
  }

  private clearLoadTimers(): void {
    if (this.vodFallbackTimer) {
      clearTimeout(this.vodFallbackTimer);
      this.vodFallbackTimer = null;
    }
    if (this.nativeCaptionRetryTimer) {
      clearTimeout(this.nativeCaptionRetryTimer);
      this.nativeCaptionRetryTimer = null;
    }
  }

  private clearLiveTimers(): void {
    if (this.liveDebounceTimer) {
      clearTimeout(this.liveDebounceTimer);
      this.liveDebounceTimer = null;
    }
    if (this.liveMaxWaitTimer) {
      clearTimeout(this.liveMaxWaitTimer);
      this.liveMaxWaitTimer = null;
    }
    if (this.liveHideTimer) {
      clearTimeout(this.liveHideTimer);
      this.liveHideTimer = null;
    }
    if (this.liveCcGraceTimer) {
      clearTimeout(this.liveCcGraceTimer);
      this.liveCcGraceTimer = null;
    }
    if (this.statusHintHideTimer) {
      clearTimeout(this.statusHintHideTimer);
      this.statusHintHideTimer = null;
    }
  }

  private stopLiveDomMode(): void {
    this.liveDomMode = false;
    this.clearLiveTimers();
    this.captionObserver?.disconnect();
    this.captionObserver = null;
    this.observedCaptionTarget = null;
  }

  private handleNavigation(): void {
    const vid = this.getVideoId();
    if (vid && vid === this.currentVideoId) return;

    this.currentVideoId = vid;
    this.cues = [];
    this.translations.clear();
    this.translatingIds.clear();
    this.liveTranslations.clear();
    this.liveSourceText = '';
    this.liveTransText = '';
    this.liveTranslateSeq = 0;
    this.isLiveStream = false;
    this.statusHint = '';
    this.hasTracks = false;
    this.loading = false;
    this.errorMsg = undefined;
    this.lastRenderedCueId = '';
    this.stopLiveDomMode();
    this.clearLoadTimers();

    const cfg = this.getConfig().interactions.youtubeSubtitles;
    this.active = Boolean(vid && cfg.enabled && cfg.autoEnable);
    this.onStatusChange?.(this.getStatus());

    setTimeout(() => {
      this.ensurePlayerUi();
      this.updatePlayerState();
      if (vid) {
        window.postMessage({ source: SOURCE, type: 'REQUEST_TRACKS' }, '*');
        if (this.active) {
          void this.ensureSubtitlesLoaded();
        }
      }
    }, 600);
  }

  private handleWindowMessage(event: MessageEvent): void {
    if (event.source !== window || !event.data || event.data.source !== SOURCE) return;
    const { type, payload } = event.data as {
      type: string;
      payload?: { body?: string; tracks?: CaptionTrack[]; url?: string; isLive?: boolean };
    };

    if (type === 'TIMEDTEXT_CAPTURED' && payload?.body) {
      // For live streams, timedtext requests (if any) are rolling segments whose timestamps
      // may not align with player currentTime; prefer native DOM caption observation.
      if (this.isLiveStream) return;

      const raw = parseTimedTextPayload(payload.body);
      const merged = mergeSubtitleCues(raw);
      if (merged.length > 0) {
        this.stopLiveDomMode();
        this.clearLoadTimers();
        this.cues = merged;
        this.hasTracks = true;
        this.loading = false;
        this.statusHint = '';
        this.errorMsg = undefined;
        this.translations.clear();
        this.translatingIds.clear();
        this.lastRenderedCueId = '';
        this.onStatusChange?.(this.getStatus());
        if (this.active) {
          this.renderCurrentCue();
          void this.prefetchUpcoming();
        }
      }
    } else if (type === 'TRACKS_RESPONSE' && Array.isArray(payload?.tracks)) {
      const detectedLive = Boolean(payload.isLive) || this.detectLiveDom();
      if (detectedLive) {
        this.isLiveStream = true;
      }

      if (this.isLiveStream) {
        this.hasTracks = payload.tracks.length > 0 || this.isNativeCaptionButtonAvailable();
        if (this.active) {
          this.enterLiveDomMode();
        } else {
          this.onStatusChange?.(this.getStatus());
        }
        return;
      }

      this.hasTracks = payload.tracks.length > 0;
      if (this.active && this.cues.length === 0) {
        if (payload.tracks.length > 0) {
          const picked = this.pickPreferredTrack(payload.tracks);
          if (picked?.baseUrl) {
            this.loading = true;
            window.postMessage(
              { source: SOURCE, type: 'FETCH_TRACK', payload: { url: picked.baseUrl } },
              '*'
            );
          }
        } else {
          // No static captionTracks available; fall back to native DOM captions or clear loading state
          this.enterLiveDomMode();
        }
      }
      this.onStatusChange?.(this.getStatus());
    } else if (type === 'TRACK_FETCH_EMPTY') {
      // Fallback: trigger YouTube native CC and observe native caption DOM
      if (this.active && this.cues.length === 0) {
        this.enterLiveDomMode();
      } else {
        this.loading = false;
        this.onStatusChange?.(this.getStatus());
      }
    }
  }

  private pickPreferredTrack(tracks: CaptionTrack[]): CaptionTrack | undefined {
    const manualEn = tracks.find((t) => t.languageCode.startsWith('en') && t.kind !== 'asr');
    if (manualEn) return manualEn;
    const anyEn = tracks.find((t) => t.languageCode.startsWith('en'));
    if (anyEn) return anyEn;
    const manualOther = tracks.find((t) => t.kind !== 'asr');
    return manualOther ?? tracks[0];
  }

  private triggerNativeCaptionLoad(): void {
    const ccBtn = this.getNativeCaptionButton();
    if (!ccBtn || !this.isNativeCaptionButtonAvailable()) return;
    const pressed = ccBtn.getAttribute('aria-pressed') === 'true';
    if (!pressed) {
      ccBtn.click();
    }
  }

  private async ensureSubtitlesLoaded(): Promise<void> {
    if (this.cues.length > 0) return;

    if (this.isLiveStream || this.detectLiveDom()) {
      this.isLiveStream = true;
      this.enterLiveDomMode();
      return;
    }

    this.clearLoadTimers();
    this.loading = true;
    this.statusHint = '';
    if (this.overlayEl) {
      this.overlayEl.style.visibility = 'visible';
    }
    this.renderOverlayText('正在获取字幕轨道…', '');
    window.postMessage({ source: SOURCE, type: 'REQUEST_TRACKS' }, '*');

    // Ensure native captions are active if nothing arrives within 1s
    this.nativeCaptionRetryTimer = setTimeout(() => {
      this.nativeCaptionRetryTimer = null;
      if (this.active && this.cues.length === 0 && !this.liveDomMode) {
        this.triggerNativeCaptionLoad();
      }
    }, 1000);

    // Fallback to live/native DOM caption observation if /api/timedtext does not arrive in time
    this.vodFallbackTimer = setTimeout(() => {
      this.vodFallbackTimer = null;
      if (this.active && this.cues.length === 0 && !this.liveDomMode) {
        this.enterLiveDomMode();
      }
    }, VOD_FALLBACK_TIMEOUT_MS);
  }

  private enterLiveDomMode(): void {
    this.clearLoadTimers();
    this.loading = false;
    this.liveDomMode = true;

    this.tryActivateLiveCaptions();
    this.attachCaptionObserver();
    this.handleLiveCaptionMutation();
    this.renderCurrentCue();
    this.onStatusChange?.(this.getStatus());
  }

  private tryActivateLiveCaptions(): void {
    const ccAvailable = this.isNativeCaptionButtonAvailable();
    if (ccAvailable) {
      if (this.liveCcGraceTimer) {
        clearTimeout(this.liveCcGraceTimer);
        this.liveCcGraceTimer = null;
      }
      if (this.statusHintHideTimer) {
        clearTimeout(this.statusHintHideTimer);
        this.statusHintHideTimer = null;
      }
      this.triggerNativeCaptionLoad();
      this.hasTracks = true;
      if (!this.liveSourceText) {
        this.statusHint = this.isLiveStream ? '等待直播字幕…' : '等待字幕…';
      }
      return;
    }

    if (this.readNativeCaptionText()) {
      this.hasTracks = true;
      return;
    }

    // CC button may still be initializing right after navigation; wait briefly before showing unavailable
    if (!this.liveSourceText && !this.liveCcGraceTimer && !this.statusHint) {
      this.statusHint = this.isLiveStream ? '等待直播字幕…' : '等待字幕…';
      this.liveCcGraceTimer = setTimeout(() => {
        this.liveCcGraceTimer = null;
        if (!this.active || !this.liveDomMode || this.liveSourceText) return;
        if (this.isNativeCaptionButtonAvailable()) {
          this.tryActivateLiveCaptions();
          this.renderCurrentCue();
          this.onStatusChange?.(this.getStatus());
          return;
        }
        this.hasTracks = false;
        this.statusHint = this.isLiveStream ? '当前直播暂无可用字幕' : '当前视频暂无可用字幕';
        this.renderCurrentCue();
        this.onStatusChange?.(this.getStatus());

        this.statusHintHideTimer = setTimeout(() => {
          this.statusHintHideTimer = null;
          if (!this.liveSourceText && this.statusHint) {
            this.statusHint = '';
            this.renderCurrentCue();
          }
        }, STATUS_HINT_AUTOHIDE_MS);
      }, LIVE_CC_READY_GRACE_MS);
    }
  }

  private attachCaptionObserver(): void {
    if (!this.liveDomMode || !this.active) return;
    const player = document.getElementById('movie_player');
    if (!player) return;

    const container =
      player.querySelector<HTMLElement>('.ytp-caption-window-container') ?? player;
    if (this.observedCaptionTarget === container && this.captionObserver) return;

    this.captionObserver?.disconnect();
    this.observedCaptionTarget = container;
    this.captionObserver = new MutationObserver(() => {
      // If we were observing #movie_player as a fallback, narrow down once caption container exists
      if (this.observedCaptionTarget === player) {
        const captionContainer = player.querySelector<HTMLElement>('.ytp-caption-window-container');
        if (captionContainer) {
          this.attachCaptionObserver();
        }
      }
      this.handleLiveCaptionMutation();
    });
    this.captionObserver.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  private readNativeCaptionText(): string {
    const player = document.getElementById('movie_player');
    if (!player) return '';
    const segments = player.querySelectorAll<HTMLElement>(
      '.ytp-caption-window-container .ytp-caption-segment'
    );
    if (segments.length === 0) return '';

    const parts: string[] = [];
    for (const seg of segments) {
      const txt = seg.textContent?.trim();
      if (txt) parts.push(txt);
    }
    if (parts.length === 0) return '';
    return normalizeLiveCaptionText(parts.join(' '));
  }

  private handleLiveCaptionMutation(): void {
    if (!this.active || !this.liveDomMode) return;

    const text = this.readNativeCaptionText();
    if (!text) {
      if (this.liveSourceText && !this.liveHideTimer) {
        this.liveHideTimer = setTimeout(() => {
          this.liveHideTimer = null;
          if (!this.readNativeCaptionText()) {
            this.liveSourceText = '';
            this.liveTransText = '';
            this.renderCurrentCue();
          }
        }, LIVE_EMPTY_HIDE_MS);
      }
      return;
    }

    if (this.liveHideTimer) {
      clearTimeout(this.liveHideTimer);
      this.liveHideTimer = null;
    }

    this.statusHint = '';
    this.hasTracks = true;
    this.loading = false;

    if (text === this.liveSourceText) return;
    this.liveSourceText = text;

    const cached = this.liveTranslations.get(text);
    if (cached) {
      if (this.liveDebounceTimer) {
        clearTimeout(this.liveDebounceTimer);
        this.liveDebounceTimer = null;
      }
      if (this.liveMaxWaitTimer) {
        clearTimeout(this.liveMaxWaitTimer);
        this.liveMaxWaitTimer = null;
      }
      this.liveTransText = cached;
      this.renderCurrentCue();
      return;
    }

    // Immediately show latest source text while keeping previous translation to avoid flicker
    this.renderCurrentCue();

    if (this.liveDebounceTimer) {
      clearTimeout(this.liveDebounceTimer);
    }
    this.liveDebounceTimer = setTimeout(() => {
      this.liveDebounceTimer = null;
      void this.flushLiveTranslation();
    }, LIVE_TRANSLATE_DEBOUNCE_MS);

    if (!this.liveMaxWaitTimer) {
      this.liveMaxWaitTimer = setTimeout(() => {
        this.liveMaxWaitTimer = null;
        void this.flushLiveTranslation();
      }, LIVE_TRANSLATE_MAX_WAIT_MS);
    }
  }

  private async flushLiveTranslation(): Promise<void> {
    if (this.liveDebounceTimer) {
      clearTimeout(this.liveDebounceTimer);
      this.liveDebounceTimer = null;
    }
    if (this.liveMaxWaitTimer) {
      clearTimeout(this.liveMaxWaitTimer);
      this.liveMaxWaitTimer = null;
    }

    if (!this.active || !this.liveDomMode) return;
    const text = this.liveSourceText;
    if (!text) return;

    const cached = this.liveTranslations.get(text);
    if (cached) {
      this.liveTransText = cached;
      this.renderCurrentCue();
      return;
    }

    const seq = ++this.liveTranslateSeq;
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
        return;
      }
      const cfg = this.getConfig();
      const videoTitle =
        document.querySelector('h1.ytd-watch-metadata')?.textContent?.trim() ||
        document.title;
      const req: BackgroundRequest = {
        type: 'TRANSLATE_BATCH',
        payload: {
          items: [{ id: 0, text }],
          pageContext: {
            title: `YouTube Live: ${videoTitle}`,
            url: window.location.href,
          },
          targetLang: cfg.targetLang,
          sourceLang: cfg.sourceLang,
        },
      };

      const resp = (await chrome.runtime.sendMessage(req)) as MessageResponse<TranslateBatchResponse>;
      if (resp?.ok) {
        const translated = resp.data.results[0]?.text ?? '';
        if (translated) {
          if (this.liveTranslations.size >= LIVE_CACHE_LIMIT) {
            const oldestKey = this.liveTranslations.keys().next().value;
            if (oldestKey !== undefined) {
              this.liveTranslations.delete(oldestKey);
            }
          }
          this.liveTranslations.set(text, translated);
        }
        this.errorMsg = undefined;
        if (seq === this.liveTranslateSeq && this.active && this.liveDomMode) {
          this.liveTransText = translated;
          this.renderCurrentCue();
        }
      } else if (resp && !resp.ok) {
        this.errorMsg = resp.error;
      }
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    }
  }

  private ensurePlayerUi(): void {
    if (!this.getConfig().interactions.youtubeSubtitles.enabled) return;
    const player = document.getElementById('movie_player');
    if (!player) return;

    // 1. Mount toolbar button inside .ytp-right-controls
    const rightControls = player.querySelector('.ytp-right-controls');
    if (rightControls && !rightControls.querySelector('.it-yt-sub-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ytp-button it-yt-sub-btn';
      btn.title = 'ImmerTranslate 双语字幕';
      btn.setAttribute('aria-label', 'Toggle ImmerTranslate bilingual subtitles');
      const badge = document.createElement('span');
      badge.className = 'it-yt-btn-badge';
      badge.textContent = '双语';
      btn.appendChild(badge);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.toggle();
      });
      rightControls.prepend(btn);
      this.toggleBtn = btn;
    }

    // 2. Mount overlay inside #movie_player (persists across theater & fullscreen)
    if (!player.querySelector('.it-yt-overlay')) {
      const overlay = document.createElement('div');
      overlay.className = 'it-yt-overlay';
      overlay.style.display = 'none';

      const sourceEl = document.createElement('div');
      sourceEl.className = 'it-yt-line it-yt-source';

      const transEl = document.createElement('div');
      transEl.className = 'it-yt-line it-yt-trans';

      overlay.appendChild(sourceEl);
      overlay.appendChild(transEl);
      this.enableVerticalDrag(overlay);

      player.appendChild(overlay);
      this.overlayEl = overlay;
      this.sourceLineEl = sourceEl;
      this.transLineEl = transEl;
      this.applyOverlayStyles();
    }

    // 3. Attach video element listeners
    const video = player.querySelector<HTMLVideoElement>('video.html5-main-video');
    if (video && video !== this.videoEl) {
      this.detachVideoListeners();
      this.videoEl = video;
      video.addEventListener('timeupdate', this.onTimeUpdate);
      video.addEventListener('seeked', this.onSeeked);
    }

    if (this.liveDomMode && this.active) {
      if (!this.hasTracks && this.isNativeCaptionButtonAvailable()) {
        this.tryActivateLiveCaptions();
        this.renderCurrentCue();
        this.onStatusChange?.(this.getStatus());
      }
      this.attachCaptionObserver();
    }

    this.updatePlayerState();
  }

  private enableVerticalDrag(overlay: HTMLElement): void {
    this.dragCleanup?.();
    let dragging = false;
    let startY = 0;
    let startOffset = this.offsetBottomPx;

    const onMouseDown = (e: MouseEvent) => {
      dragging = true;
      startY = e.clientY;
      startOffset = this.offsetBottomPx;
      e.stopPropagation();
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!dragging) return;
      const dy = startY - e.clientY;
      this.offsetBottomPx = Math.max(24, Math.min(320, startOffset + dy));
      overlay.style.bottom = `${this.offsetBottomPx}px`;
    };

    const onMouseUp = () => {
      dragging = false;
    };

    overlay.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    this.dragCleanup = () => {
      overlay.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }

  private applyOverlayStyles(): void {
    if (!this.overlayEl || !this.sourceLineEl || !this.transLineEl) return;
    const ytCfg = this.getConfig().interactions.youtubeSubtitles;
    this.overlayEl.style.bottom = `${this.offsetBottomPx}px`;
    this.overlayEl.style.fontSize = `${ytCfg.fontSize}px`;

    if (ytCfg.order === 'translation-first') {
      this.overlayEl.style.flexDirection = 'column-reverse';
    } else {
      this.overlayEl.style.flexDirection = 'column';
    }

    this.sourceLineEl.style.display = ytCfg.displayMode === 'translated-only' ? 'none' : 'block';
  }

  private updatePlayerState(): void {
    const player = document.getElementById('movie_player');
    if (player) {
      player.classList.toggle('it-yt-bilingual-active', this.active);
    }
    if (this.toggleBtn) {
      this.toggleBtn.classList.toggle('it-yt-sub-btn-active', this.active);
    }
    if (this.overlayEl) {
      this.overlayEl.style.display = this.active ? 'flex' : 'none';
    }
  }

  private detachVideoListeners(): void {
    if (!this.videoEl) return;
    this.videoEl.removeEventListener('timeupdate', this.onTimeUpdate);
    this.videoEl.removeEventListener('seeked', this.onSeeked);
    this.videoEl = null;
  }

  private onTimeUpdate = (): void => {
    if (!this.active) return;
    if (this.liveDomMode) {
      if (!this.hasTracks && this.isNativeCaptionButtonAvailable()) {
        this.tryActivateLiveCaptions();
        this.renderCurrentCue();
        this.onStatusChange?.(this.getStatus());
      }
      this.attachCaptionObserver();
      this.handleLiveCaptionMutation();
      return;
    }
    this.renderCurrentCue();
    void this.prefetchUpcoming();
  };

  private onSeeked = (): void => {
    if (!this.active) return;
    if (this.liveDomMode) {
      this.handleLiveCaptionMutation();
      return;
    }
    this.lastRenderedCueId = '';
    this.renderCurrentCue();
    void this.prefetchUpcoming();
  };

  private renderCurrentCue(): void {
    if (!this.active || !this.overlayEl) return;

    if (this.liveDomMode) {
      if (this.liveSourceText) {
        this.overlayEl.style.visibility = 'visible';
        this.renderOverlayText(this.liveSourceText, this.liveTransText || '…');
      } else if (this.statusHint) {
        this.overlayEl.style.visibility = 'visible';
        this.renderOverlayText(this.statusHint, '');
      } else {
        this.overlayEl.style.visibility = 'hidden';
        this.renderOverlayText('', '');
      }
      return;
    }

    if (this.cues.length === 0) {
      if (this.loading) {
        this.overlayEl.style.visibility = 'visible';
        this.renderOverlayText('正在加载双语字幕…', '');
      } else if (this.statusHint) {
        this.overlayEl.style.visibility = 'visible';
        this.renderOverlayText(this.statusHint, '');
      } else {
        this.overlayEl.style.visibility = 'hidden';
        this.renderOverlayText('', '');
      }
      return;
    }

    const currentMs = Math.round((this.videoEl?.currentTime ?? 0) * 1000);
    const idx = findActiveCueIndex(this.cues, currentMs);
    if (idx === -1) {
      this.lastRenderedCueId = '';
      this.overlayEl.style.visibility = 'hidden';
      return;
    }

    const cue = this.cues[idx];
    const trans = this.translations.get(cue.id) ?? (this.translatingIds.has(cue.id) ? '…' : '');
    const key = `${cue.id}|${trans}`;
    if (key === this.lastRenderedCueId) return;

    this.lastRenderedCueId = key;
    this.overlayEl.style.visibility = 'visible';
    this.renderOverlayText(cue.text, trans);
  }

  private renderOverlayText(sourceText: string, transText: string): void {
    if (!this.sourceLineEl || !this.transLineEl) return;
    this.sourceLineEl.textContent = sourceText;
    this.transLineEl.textContent = transText;
  }

  private async prefetchUpcoming(): Promise<void> {
    if (!this.active || this.cues.length === 0) return;

    const currentMs = Math.round((this.videoEl?.currentTime ?? 0) * 1000);
    let startIdx = findActiveCueIndex(this.cues, currentMs);
    if (startIdx === -1) {
      startIdx = this.cues.findIndex((c) => c.startMs >= currentMs);
      if (startIdx === -1) return;
    }

    const endIdx = Math.min(this.cues.length, startIdx + WINDOW_AHEAD_CUES);
    const needed: Array<{ idx: number; cue: SubtitleCue }> = [];
    for (let i = startIdx; i < endIdx; i++) {
      const cue = this.cues[i];
      if (!this.translations.has(cue.id) && !this.translatingIds.has(cue.id)) {
        needed.push({ idx: i, cue });
      }
    }

    if (needed.length === 0) return;

    const chunk = needed.slice(0, TRANSLATE_CHUNK_SIZE);
    for (const item of chunk) {
      this.translatingIds.add(item.cue.id);
    }

    try {
      if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
        return;
      }
      const cfg = this.getConfig();
      const videoTitle =
        document.querySelector('h1.ytd-watch-metadata')?.textContent?.trim() ||
        document.title;
      const req: BackgroundRequest = {
        type: 'TRANSLATE_BATCH',
        payload: {
          items: chunk.map((c) => ({ id: c.idx, text: c.cue.text })),
          pageContext: {
            title: `YouTube Video: ${videoTitle}`,
            url: window.location.href,
          },
          targetLang: cfg.targetLang,
          sourceLang: cfg.sourceLang,
        },
      };

      const resp = (await chrome.runtime.sendMessage(req)) as MessageResponse<TranslateBatchResponse>;
      if (resp?.ok) {
        for (const r of resp.data.results) {
          const cue = this.cues[r.id];
          if (cue) {
            this.translations.set(cue.id, r.text);
          }
        }
        this.errorMsg = undefined;
        this.renderCurrentCue();
      } else if (resp && !resp.ok) {
        this.errorMsg = resp.error;
      }
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      for (const item of chunk) {
        this.translatingIds.delete(item.cue.id);
      }
    }
  }
}
