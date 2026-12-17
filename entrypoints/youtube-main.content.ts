export interface YtCaptionTrack {
  baseUrl: string;
  languageCode: string;
  name?: { simpleText?: string };
  kind?: string;
}

const SOURCE = 'immer-translate-yt';

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    if ((window as unknown as Record<string, boolean>).__itYtHooked) return;
    (window as unknown as Record<string, boolean>).__itYtHooked = true;

    const postToIsolated = (type: string, payload: unknown) => {
      window.postMessage({ source: SOURCE, type, payload }, '*');
    };

    const isTimedTextUrl = (url: string) =>
      url.includes('/api/timedtext') || url.includes('timedtext?');

    // Passively intercept fetch for /api/timedtext
    const originalFetch = window.fetch;
    window.fetch = async function (...args: Parameters<typeof fetch>) {
      const response = await originalFetch.apply(this, args);
      try {
        const reqUrl =
          typeof args[0] === 'string'
            ? args[0]
            : args[0] instanceof Request
              ? args[0].url
              : String(args[0]);
        if (isTimedTextUrl(reqUrl)) {
          const cloned = response.clone();
          void cloned.text().then((body) => {
            if (body) {
              postToIsolated('TIMEDTEXT_CAPTURED', { url: reqUrl, body });
            }
          });
        }
      } catch {
        // Never break YouTube fetch
      }
      return response;
    };

    // Passively intercept XMLHttpRequest for /api/timedtext
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const xhrUrlMap = new WeakMap<XMLHttpRequest, string>();

    XMLHttpRequest.prototype.open = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      user?: string | null,
      password?: string | null
    ) {
      try {
        xhrUrlMap.set(this, String(url));
      } catch {
        // Ignore
      }
      return origOpen.call(this, method, url, async ?? true, user ?? null, password ?? null);
    };

    XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      const url = xhrUrlMap.get(this);
      if (url && isTimedTextUrl(url)) {
        this.addEventListener('load', () => {
          try {
            if (typeof this.responseText === 'string' && this.responseText) {
              postToIsolated('TIMEDTEXT_CAPTURED', {
                url,
                body: this.responseText,
              });
            }
          } catch {
            // Ignore
          }
        });
      }
      return origSend.call(this, body);
    };

    interface YtPlayerResponse {
      captions?: {
        playerCaptionsTracklistRenderer?: { captionTracks?: YtCaptionTrack[] };
      };
      videoDetails?: {
        isLive?: boolean;
      };
      microformat?: {
        playerMicroformatRenderer?: {
          liveBroadcastDetails?: {
            isLiveNow?: boolean;
          };
        };
      };
    }

    const getPlayerInfo = (): { tracks: YtCaptionTrack[]; isLive: boolean } => {
      try {
        const player = document.getElementById('movie_player') as
          | (HTMLElement & { getPlayerResponse?: () => YtPlayerResponse })
          | null;
        const playerResp = player?.getPlayerResponse?.();
        const initResp = (
          window as unknown as {
            ytInitialPlayerResponse?: YtPlayerResponse;
          }
        ).ytInitialPlayerResponse;

        const resp = playerResp ?? initResp;
        const fromPlayer =
          playerResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        const fromInit =
          initResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        const tracks =
          Array.isArray(fromPlayer) && fromPlayer.length > 0
            ? fromPlayer
            : Array.isArray(fromInit)
              ? fromInit
              : [];

        const isLive = Boolean(
          resp?.videoDetails?.isLive ||
            resp?.microformat?.playerMicroformatRenderer?.liveBroadcastDetails?.isLiveNow
        );

        return { tracks, isLive };
      } catch {
        return { tracks: [], isLive: false };
      }
    };

    window.addEventListener('message', (event) => {
      if (event.source !== window || !event.data || event.data.source !== SOURCE) return;
      const { type, payload } = event.data as { type: string; payload?: { url?: string } };

      if (type === 'REQUEST_TRACKS') {
        const { tracks, isLive } = getPlayerInfo();
        postToIsolated('TRACKS_RESPONSE', { tracks, isLive });
      } else if (type === 'FETCH_TRACK' && payload?.url) {
        const targetUrl = payload.url.includes('fmt=')
          ? payload.url
          : `${payload.url}&fmt=json3`;
        void originalFetch(targetUrl)
          .then((res) => (res.ok ? res.text() : ''))
          .then((body) => {
            if (body) {
              postToIsolated('TIMEDTEXT_CAPTURED', { url: targetUrl, body });
            } else {
              postToIsolated('TRACK_FETCH_EMPTY', { url: targetUrl });
            }
          })
          .catch(() => {
            postToIsolated('TRACK_FETCH_EMPTY', { url: targetUrl });
          });
      }
    });
  },
});
