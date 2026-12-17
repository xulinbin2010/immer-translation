import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../../types/config';
import { YouTubeSubtitlesController } from '../youtubeSubtitles';

function setupYouTubeDom(options: { isLive?: boolean; hasCcButton?: boolean } = {}) {
  const player = document.createElement('div');
  player.id = 'movie_player';
  if (options.isLive) {
    player.classList.add('ytp-live');
  }

  const video = document.createElement('video');
  video.className = 'html5-main-video';
  player.appendChild(video);

  const rightControls = document.createElement('div');
  rightControls.className = 'ytp-right-controls';
  if (options.hasCcButton !== false) {
    const ccBtn = document.createElement('button');
    ccBtn.className = 'ytp-subtitles-button';
    ccBtn.setAttribute('aria-pressed', 'false');
    ccBtn.addEventListener('click', () => {
      const next = ccBtn.getAttribute('aria-pressed') === 'true' ? 'false' : 'true';
      ccBtn.setAttribute('aria-pressed', next);
    });
    rightControls.appendChild(ccBtn);
  }
  player.appendChild(rightControls);

  const captionContainer = document.createElement('div');
  captionContainer.className = 'ytp-caption-window-container';
  player.appendChild(captionContainer);

  document.body.innerHTML = '';
  document.body.appendChild(player);

  return { player, video, captionContainer };
}

describe('YouTubeSubtitlesController live support', () => {
  const sendMessageMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    sendMessageMock.mockReset();
    sendMessageMock.mockResolvedValue({
      ok: true,
      data: { results: [{ id: 0, text: '欢迎来到直播间' }], cacheHits: 0 },
    });
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        id: 'test-ext-id',
        sendMessage: sendMessageMock,
      },
    };
    window.history.pushState({}, '', '/watch?v=pyxTDH_S260');
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('observes native DOM captions and translates them on YouTube Live streams', async () => {
    const { captionContainer } = setupYouTubeDom({ isLive: true, hasCcButton: true });
    const controller = new YouTubeSubtitlesController(() => DEFAULT_CONFIG);
    controller.start();

    await controller.toggle();

    // Native CC button should be toggled on and loading should be false
    const ccBtn = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    expect(ccBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(controller.getStatus().loading).toBe(false);

    // Waiting hint shown initially (not stuck on "正在加载双语字幕…")
    const sourceLine = document.querySelector<HTMLElement>('.it-yt-source');
    const transLine = document.querySelector<HTMLElement>('.it-yt-trans');
    expect(sourceLine?.textContent).toBe('等待直播字幕…');

    // Simulate YouTube Live rendering caption segments into DOM
    const seg = document.createElement('span');
    seg.className = 'ytp-caption-segment';
    seg.textContent = 'Welcome to the live stream';
    captionContainer.appendChild(seg);

    // Flush MutationObserver microtasks & debounce timer
    await vi.advanceTimersByTimeAsync(500);

    expect(sendMessageMock).toHaveBeenCalledTimes(1);
    expect(sourceLine?.textContent).toBe('Welcome to the live stream');
    expect(transLine?.textContent).toBe('欢迎来到直播间');

    controller.dispose();
  });

  it('shows unavailable message after grace period when live stream has no CC button, then auto-hides', async () => {
    setupYouTubeDom({ isLive: true, hasCcButton: false });
    const controller = new YouTubeSubtitlesController(() => DEFAULT_CONFIG);
    controller.start();

    await controller.toggle();

    expect(controller.getStatus().loading).toBe(false);
    const sourceLine = document.querySelector<HTMLElement>('.it-yt-source');
    const overlay = document.querySelector<HTMLElement>('.it-yt-overlay');
    expect(sourceLine?.textContent).toBe('等待直播字幕…');

    await vi.advanceTimersByTimeAsync(3100);
    expect(controller.getStatus().hasTracks).toBe(false);
    expect(sourceLine?.textContent).toBe('当前直播暂无可用字幕');

    await vi.advanceTimersByTimeAsync(4100);
    expect(overlay?.style.visibility).toBe('hidden');

    controller.dispose();
  });

  it('ignores hidden miniplayer CC button outside #movie_player', async () => {
    const { player } = setupYouTubeDom({ isLive: true, hasCcButton: true });
    // Prepend a hidden miniplayer CC button earlier in DOM
    const hiddenMiniBtn = document.createElement('button');
    hiddenMiniBtn.className = 'ytp-subtitles-button';
    hiddenMiniBtn.style.display = 'none';
    document.body.insertBefore(hiddenMiniBtn, player);

    const controller = new YouTubeSubtitlesController(() => DEFAULT_CONFIG);
    controller.start();

    await controller.toggle();

    const mainCcBtn = player.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    expect(mainCcBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(controller.getStatus().hasTracks).toBe(true);

    controller.dispose();
  });

  it('exits loading state on TRACKS_RESPONSE with isLive=true even without ytp-live DOM class', async () => {
    setupYouTubeDom({ isLive: false, hasCcButton: true });
    const controller = new YouTubeSubtitlesController(() => DEFAULT_CONFIG);
    controller.start();

    await controller.toggle();
    expect(controller.getStatus().loading).toBe(true);

    // Simulate main-world TRACKS_RESPONSE indicating live stream
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: {
          source: 'immer-translate-yt',
          type: 'TRACKS_RESPONSE',
          payload: { tracks: [], isLive: true },
        },
      })
    );

    expect(controller.getStatus().loading).toBe(false);
    const sourceLine = document.querySelector<HTMLElement>('.it-yt-source');
    expect(sourceLine?.textContent).toBe('等待直播字幕…');

    controller.dispose();
  });
});
