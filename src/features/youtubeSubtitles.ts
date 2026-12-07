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
  parseTimedTextPayload,
} from './youtubeSubtitleParser';

const SOURCE = 'immer-translate-yt';
const WINDOW_AHEAD_CUES = 18;
const TRANSLATE_CHUNK_SIZE = 12;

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
  private errorMsg: string | undefined;
  private currentVideoId = '';
  private overlayEl: HTMLElement | null = null;
  private sourceLineEl: HTMLElement | null = null;
  private transLineEl: HTMLElement | null = null;
  private toggleBtn: HTMLButtonElement | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private playerObserver: MutationObserver | null = null;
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
      await this.ensureSubtitlesLoaded();
      this.renderCurrentCue();
      void this.prefetchUpcoming();
    }
    return this.getStatus();
  }

  dispose(): void {
    window.removeEventListener('message', this.messageHandler);
    window.removeEventListener('yt-navigate-finish', this.navHandler);
    this.playerObserver?.disconnect();
    this.dragCleanup?.();
    this.dragCleanup = null;
    this.detachVideoListeners();
    this.overlayEl?.remove();
    this.toggleBtn?.remove();
    document.getElementById('movie_player')?.classList.remove('it-yt-bilingual-active');
  }

  private isWatchPage(): boolean {
    return window.location.pathname === '/watch' && new URLSearchParams(window.location.search).has('v');
  }

  private getVideoId(): string {
    return new URLSearchParams(window.location.search).get('v') ?? '';
  }

  private handleNavigation(): void {
    const vid = this.getVideoId();
    if (vid && vid === this.currentVideoId) return;

    this.currentVideoId = vid;
    this.cues = [];
    this.translations.clear();
    this.translatingIds.clear();
    this.hasTracks = false;
    this.loading = false;
    this.errorMsg = undefined;
    this.lastRenderedCueId = '';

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
      payload?: { body?: string; tracks?: CaptionTrack[]; url?: string };
    };

    if (type === 'TIMEDTEXT_CAPTURED' && payload?.body) {
      const raw = parseTimedTextPayload(payload.body);
      const merged = mergeSubtitleCues(raw);
      if (merged.length > 0) {
        this.cues = merged;
        this.hasTracks = true;
        this.loading = false;
        this.errorMsg = undefined;
        this.translations.clear();
        this.translatingIds.clear();
        this.lastRenderedCueId = '';
        if (this.active) {
          this.renderCurrentCue();
          void this.prefetchUpcoming();
        }
      }
    } else if (type === 'TRACKS_RESPONSE' && Array.isArray(payload?.tracks)) {
      this.hasTracks = payload.tracks.length > 0;
      if (this.active && this.cues.length === 0 && payload.tracks.length > 0) {
        const picked = this.pickPreferredTrack(payload.tracks);
        if (picked?.baseUrl) {
          this.loading = true;
          window.postMessage(
            { source: SOURCE, type: 'FETCH_TRACK', payload: { url: picked.baseUrl } },
            '*'
          );
        }
      }
    } else if (type === 'TRACK_FETCH_EMPTY') {
      // Fallback: trigger YouTube native CC button briefly to make player fetch signed timedtext
      this.loading = false;
      this.triggerNativeCaptionLoad();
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
    const ccBtn = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    if (!ccBtn) return;
    const pressed = ccBtn.getAttribute('aria-pressed') === 'true';
    if (!pressed) {
      ccBtn.click();
    }
  }

  private async ensureSubtitlesLoaded(): Promise<void> {
    if (this.cues.length > 0) return;
    this.loading = true;
    this.renderOverlayText('正在获取字幕轨道…', '');
    window.postMessage({ source: SOURCE, type: 'REQUEST_TRACKS' }, '*');
    // Also ensure native captions are active if nothing arrives within 1s
    setTimeout(() => {
      if (this.active && this.cues.length === 0) {
        this.triggerNativeCaptionLoad();
      }
    }, 1000);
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
    this.renderCurrentCue();
    void this.prefetchUpcoming();
  };

  private onSeeked = (): void => {
    if (!this.active) return;
    this.lastRenderedCueId = '';
    this.renderCurrentCue();
    void this.prefetchUpcoming();
  };

  private renderCurrentCue(): void {
    if (!this.active || !this.overlayEl) return;
    if (this.cues.length === 0) {
      if (this.loading) {
        this.renderOverlayText('正在加载双语字幕…', '');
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
