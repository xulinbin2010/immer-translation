import { createEngine, runWithPresetConcurrency } from '../src/engines/registry';
import { filterMatchingGlossary } from '../src/engines/promptBuilder';
import { buildCacheKey, cacheDb } from '../src/storage/cacheDb';
import { getActivePreset, getActivePrompt, getConfig } from '../src/storage/configStore';
import type {
  BackgroundRequest,
  CacheStatsResponse,
  ExplainSelectionResponse,
  MessageResponse,
  TabCommand,
  TestEngineResponse,
  TranslateBatchResponse,
  TranslateInputResponse,
} from '../src/types/message';
import type { BatchTranslationItem, BatchTranslationResultItem } from '../src/types/translation';
import { sha256Hex } from '../src/utils/hash';
import { isSupportedPageUrl } from '../src/utils/urlPolicy';

const ACTIVE_ICON_PATHS = {
  16: 'icon/16.png',
  32: 'icon/32.png',
  48: 'icon/48.png',
  128: 'icon/128.png',
};

const INACTIVE_ICON_PATHS = {
  16: 'icon/inactive-16.png',
  32: 'icon/inactive-32.png',
  48: 'icon/inactive-48.png',
  128: 'icon/inactive-128.png',
};

async function injectContentScriptsToTab(tabId: number, url?: string): Promise<boolean> {
  if (!isSupportedPageUrl(url)) return false;
  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ['content-scripts/host-styles.css'],
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-scripts/content.js'],
    });
    if (url && /^https?:\/\//i.test(url) && /(^|\.)youtube\.com/i.test(new URL(url).hostname)) {
      await chrome.scripting
        .executeScript({
          target: { tabId },
          files: ['content-scripts/youtube-main.js'],
          world: 'MAIN',
        })
        .catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

async function handleTranslateBatch(
  payload: Extract<BackgroundRequest, { type: 'TRANSLATE_BATCH' }>['payload']
): Promise<TranslateBatchResponse> {
  const config = await getConfig();
  const preset = getActivePreset(config, payload.presetId);
  const template = getActivePrompt(config);
  const matchedGlossary = filterMatchingGlossary(
    payload.items.map((i) => i.text),
    config.glossary
  );
  const promptHash = await sha256Hex(`${template.systemPrompt}\n${template.userPromptTemplate}`);

  const itemKeys = await Promise.all(
    payload.items.map(async (item) => ({
      item,
      key: await buildCacheKey({
        text: item.text,
        targetLang: payload.targetLang,
        engineType: preset.type,
        model: preset.model,
        promptHash,
        matchedGlossary,
      }),
    }))
  );

  const cachedMap = await cacheDb.getMany(itemKeys.map((k) => k.key));
  const resultsById = new Map<number, BatchTranslationResultItem>();
  const missing: Array<{ item: BatchTranslationItem; key: string }> = [];
  let cacheHits = 0;

  for (const entry of itemKeys) {
    const hit = cachedMap.get(entry.key);
    if (hit !== undefined) {
      cacheHits++;
      resultsById.set(entry.item.id, { id: entry.item.id, text: hit, cached: true });
    } else {
      missing.push(entry);
    }
  }

  if (missing.length > 0) {
    const engine = createEngine(preset);
    const missingItems = missing.map((m) => m.item);
    const freshResults = await runWithPresetConcurrency(preset, () =>
      engine.translateBatch({
        items: missingItems,
        pageContext: payload.pageContext,
        targetLang: payload.targetLang,
        sourceLang: payload.sourceLang,
        template,
        matchedGlossary,
      })
    );

    const keyById = new Map(missing.map((m) => [m.item.id, m.key]));
    const toCache: Array<{ key: string; translatedText: string }> = [];

    for (const res of freshResults) {
      resultsById.set(res.id, { id: res.id, text: res.text, cached: false });
      const key = keyById.get(res.id);
      if (key && res.text.trim()) {
        toCache.push({ key, translatedText: res.text });
      }
    }

    if (toCache.length > 0) {
      await cacheDb.setMany(toCache);
    }
  }

  const orderedResults = payload.items.map(
    (item) => resultsById.get(item.id) ?? { id: item.id, text: '' }
  );

  return { results: orderedResults, cacheHits };
}

async function handleRequest(
  msg: BackgroundRequest,
  sender: chrome.runtime.MessageSender
): Promise<unknown> {
  switch (msg.type) {
    case 'TRANSLATE_BATCH':
      return handleTranslateBatch(msg.payload);

    case 'EXPLAIN_SELECTION': {
      const config = await getConfig();
      const preset = getActivePreset(config, msg.payload.presetId);
      const engine = createEngine(preset);
      const data: ExplainSelectionResponse = await runWithPresetConcurrency(preset, () =>
        engine.explainSelection({
          text: msg.payload.text,
          contextSentence: msg.payload.contextSentence,
          targetLang: msg.payload.targetLang,
        })
      );
      return data;
    }

    case 'TRANSLATE_INPUT': {
      const config = await getConfig();
      const preset = getActivePreset(config, msg.payload.presetId);
      const engine = createEngine(preset);
      const text = await runWithPresetConcurrency(preset, () =>
        engine.translateInput({
          text: msg.payload.text,
          targetLang: msg.payload.targetLang,
        })
      );
      const resp: TranslateInputResponse = { text };
      return resp;
    }

    case 'TEST_ENGINE': {
      const engine = createEngine(msg.payload.preset);
      const res: TestEngineResponse = await engine.testConnection();
      return res;
    }

    case 'CACHE_STATS': {
      const stats: CacheStatsResponse = await cacheDb.getStats();
      return stats;
    }

    case 'CACHE_CLEAR': {
      await cacheDb.clearAll();
      return { cleared: true };
    }

    case 'OPEN_OPTIONS': {
      await chrome.runtime.openOptionsPage();
      return { opened: true };
    }

    case 'UPDATE_TAB_ICON': {
      const tabId = sender.tab?.id;
      if (tabId == null) return { updated: false };
      const { active, translating } = msg.payload;
      try {
        await chrome.action.setIcon({
          tabId,
          path: active ? ACTIVE_ICON_PATHS : INACTIVE_ICON_PATHS,
        });
        await chrome.action.setTitle({
          tabId,
          title: translating
            ? 'ImmerTranslate（正在翻译…）'
            : active
              ? 'ImmerTranslate（已翻译）'
              : 'ImmerTranslate（原文状态）',
        });
      } catch {
        // Tab may have closed before icon update
      }
      return { updated: true };
    }

    case 'ENSURE_TAB_INJECTED': {
      const injected = await injectContentScriptsToTab(msg.payload.tabId, msg.payload.url);
      return { injected };
    }
  }
}

export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      chrome.contextMenus.create(
        {
          id: 'it-toggle-page',
          title: 'ImmerTranslate：翻译 / 还原当前页面',
          contexts: ['page'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
      chrome.contextMenus.create(
        {
          id: 'it-toggle-reader',
          title: 'ImmerTranslate：双语阅读模式',
          contexts: ['page'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
      chrome.contextMenus.create(
        {
          id: 'it-translate-selection',
          title: 'ImmerTranslate：翻译选中文本',
          contexts: ['selection'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    });

    // Auto-inject into already-open regular tabs (and file:// tabs if permitted)
    const getAutoInjectPatterns = async (): Promise<string[]> => {
      const patterns = ['http://*/*', 'https://*/*'];
      const allowFile = await new Promise<boolean>((resolve) => {
        if (!chrome.extension?.isAllowedFileSchemeAccess) {
          resolve(false);
          return;
        }
        chrome.extension.isAllowedFileSchemeAccess((allowed) => resolve(Boolean(allowed)));
      });
      if (allowFile) {
        patterns.push('file:///*');
      }
      return patterns;
    };

    void getAutoInjectPatterns()
      .then((urlPatterns) => chrome.tabs.query({ url: urlPatterns }))
      .then((tabs) =>
        Promise.all(
          tabs.map((tab) =>
            tab.id != null && !tab.discarded
              ? injectContentScriptsToTab(tab.id, tab.url)
              : Promise.resolve(false)
          )
        )
      )
      .catch(() => {});
  });

  const sendCommandWithInjectFallback = (tabId: number, url: string | undefined, cmd: TabCommand) => {
    void chrome.tabs.sendMessage(tabId, cmd).catch(async () => {
      const ok = await injectContentScriptsToTab(tabId, url);
      if (ok) {
        setTimeout(() => {
          void chrome.tabs.sendMessage(tabId, cmd).catch(() => {});
        }, 120);
      }
    });
  };

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab?.id || !isSupportedPageUrl(tab.url)) return;
    const cmd: TabCommand | null =
      info.menuItemId === 'it-toggle-page'
        ? { type: 'PAGE_TOGGLE_TRANSLATE' }
        : info.menuItemId === 'it-toggle-reader'
          ? { type: 'READER_TOGGLE' }
          : info.menuItemId === 'it-translate-selection' && info.selectionText
            ? { type: 'CONTEXT_TRANSLATE_SELECTION', payload: { text: info.selectionText } }
            : null;
    if (!cmd) return;

    sendCommandWithInjectFallback(tab.id, tab.url, cmd);
  });

  chrome.commands?.onCommand?.addListener((command) => {
    if (command !== 'toggle-reader-mode') return;
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (!tab?.id || !isSupportedPageUrl(tab.url)) return;
        sendCommandWithInjectFallback(tab.id, tab.url, { type: 'READER_TOGGLE' });
      })
      .catch(() => {});
  });

  chrome.runtime.onMessage.addListener((message: BackgroundRequest, sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }
    const known = [
      'TRANSLATE_BATCH',
      'EXPLAIN_SELECTION',
      'TRANSLATE_INPUT',
      'TEST_ENGINE',
      'CACHE_STATS',
      'CACHE_CLEAR',
      'OPEN_OPTIONS',
      'UPDATE_TAB_ICON',
      'ENSURE_TAB_INJECTED',
    ];
    if (!known.includes(message.type)) {
      return false;
    }

    void handleRequest(message, sender)
      .then((data) => {
        try {
          sendResponse({ ok: true, data } satisfies MessageResponse<unknown>);
        } catch {
          // Receiver closed
        }
      })
      .catch((err) => {
        const errorMsg = err instanceof Error ? err.message : String(err);
        try {
          sendResponse({ ok: false, error: errorMsg } satisfies MessageResponse<never>);
        } catch {
          // Receiver closed
        }
      });

    return true;
  });
});
