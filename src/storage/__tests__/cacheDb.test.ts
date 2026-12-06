import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildCacheKey, TranslationCacheDB } from '../cacheDb';

describe('TranslationCacheDB', () => {
  let db: TranslationCacheDB;

  beforeEach(async () => {
    db = new TranslationCacheDB({ maxEntries: 3, ttlMs: 60_000 });
    await db.clearAll();
  });

  it('builds deterministic cache keys and stores/retrieves translations', async () => {
    const k1 = await buildCacheKey({
      text: 'Hello world',
      targetLang: 'zh-CN',
      engineType: 'openai-compatible',
      model: 'gpt-4o-mini',
      promptHash: 'abc',
      matchedGlossary: [],
    });
    const k2 = await buildCacheKey({
      text: '  Hello world  ',
      targetLang: 'zh-CN',
      engineType: 'openai-compatible',
      model: 'gpt-4o-mini',
      promptHash: 'abc',
      matchedGlossary: [],
    });
    expect(k1).toBe(k2);

    await db.setMany([{ key: k1, translatedText: '你好世界' }]);
    const found = await db.getMany([k1, 'missing-key']);
    expect(found.get(k1)).toBe('你好世界');
    expect(found.has('missing-key')).toBe(false);
  });

  it('evicts oldest records when exceeding maxEntries and clears cleanly', async () => {
    await db.setMany([
      { key: 'k1', translatedText: 't1' },
      { key: 'k2', translatedText: 't2' },
      { key: 'k3', translatedText: 't3' },
      { key: 'k4', translatedText: 't4' },
    ]);

    const stats = await db.getStats();
    expect(stats.count).toBe(3);

    await db.clearAll();
    const afterClear = await db.getStats();
    expect(afterClear.count).toBe(0);
  });
});
