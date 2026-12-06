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

async function sendCommandToActiveTab(cmd: TabCommand): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) return;
    await chrome.tabs.sendMessage(tab.id, cmd).catch(() => {});
  } catch {
    // Ignore tabs without content script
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

async function handleRequest(msg: BackgroundRequest): Promise<unknown> {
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
          id: 'it-translate-selection',
          title: 'ImmerTranslate：翻译选中文本',
          contexts: ['selection'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    });
  });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) return;
    if (info.menuItemId === 'it-toggle-page') {
      void chrome.tabs
        .sendMessage(tab.id, { type: 'PAGE_TOGGLE_TRANSLATE' } satisfies TabCommand)
        .catch(() => {});
    } else if (info.menuItemId === 'it-translate-selection' && info.selectionText) {
      void chrome.tabs
        .sendMessage(tab.id, {
          type: 'CONTEXT_TRANSLATE_SELECTION',
          payload: { text: info.selectionText },
        } satisfies TabCommand)
        .catch(() => {});
    }
  });

  chrome.commands.onCommand.addListener((command) => {
    if (command === 'toggle-page-translate') {
      void sendCommandToActiveTab({ type: 'PAGE_TOGGLE_TRANSLATE' });
    } else if (command === 'toggle-display-mode') {
      void (async () => {
        const cfg = await getConfig();
        const nextMode = cfg.display.mode === 'bilingual' ? 'translated-only' : 'bilingual';
        await sendCommandToActiveTab({
          type: 'PAGE_SET_DISPLAY_MODE',
          payload: { mode: nextMode },
        });
      })();
    }
  });

  chrome.runtime.onMessage.addListener((message: BackgroundRequest, _sender, sendResponse) => {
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
    ];
    if (!known.includes(message.type)) {
      return false;
    }

    void handleRequest(message)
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
