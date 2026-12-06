import { sha256Hex } from '../utils/hash';
import type { GlossaryEntry } from '../types/config';

const DB_NAME = 'immer_translate_cache_db';
const DB_VERSION = 1;
const STORE_NAME = 'translations';

export const DEFAULT_MAX_CACHE_ENTRIES = 10_000;
export const DEFAULT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface CacheRecord {
  key: string;
  translatedText: string;
  createdAt: number;
  lastAccessedAt: number;
  byteSize: number;
}

export interface CacheKeyParams {
  text: string;
  targetLang: string;
  engineType: string;
  model: string;
  promptHash: string;
  matchedGlossary: GlossaryEntry[];
}

export async function buildCacheKey(params: CacheKeyParams): Promise<string> {
  const glossarySig = params.matchedGlossary
    .map((g) => `${g.source}=>${g.target}`)
    .sort()
    .join('|');
  const raw = [
    params.text.trim(),
    params.targetLang,
    params.engineType,
    params.model,
    params.promptHash,
    glossarySig,
  ].join('\u0001');
  return sha256Hex(raw);
}

export class TranslationCacheDB {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private maxEntries: number;
  private ttlMs: number;

  constructor(options?: { maxEntries?: number; ttlMs?: number }) {
    this.maxEntries = options?.maxEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
    this.ttlMs = options?.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  }

  private getDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not available'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  async getMany(keys: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (keys.length === 0) return result;
    try {
      const db = await this.getDb();
      const now = Date.now();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      await Promise.all(
        keys.map(
          (key) =>
            new Promise<void>((resolve) => {
              const req = store.get(key);
              req.onsuccess = () => {
                const record = req.result as CacheRecord | undefined;
                if (!record) {
                  resolve();
                  return;
                }
                if (now - record.createdAt > this.ttlMs) {
                  store.delete(key);
                  resolve();
                  return;
                }
                result.set(key, record.translatedText);
                record.lastAccessedAt = now;
                store.put(record);
                resolve();
              };
              req.onerror = () => resolve();
            })
        )
      );
    } catch {
      // Cache failure should never break translation
    }
    return result;
  }

  async setMany(entries: Array<{ key: string; translatedText: string }>): Promise<void> {
    if (entries.length === 0) return;
    try {
      const db = await this.getDb();
      const now = Date.now();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      for (const entry of entries) {
        const byteSize = new TextEncoder().encode(entry.translatedText).byteLength + entry.key.length;
        const record: CacheRecord = {
          key: entry.key,
          translatedText: entry.translatedText,
          createdAt: now,
          lastAccessedAt: now,
          byteSize,
        };
        store.put(record);
      }

      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

      await this.evictIfNeeded();
    } catch {
      // Non-fatal
    }
  }

  async evictIfNeeded(): Promise<number> {
    try {
      const db = await this.getDb();
      const count = await new Promise<number>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

      if (count <= this.maxEntries) return 0;

      const toDelete = count - this.maxEntries;
      let deleted = 0;

      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const index = store.index('lastAccessedAt');
        const cursorReq = index.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor || deleted >= toDelete) {
            resolve();
            return;
          }
          store.delete(cursor.primaryKey);
          deleted++;
          cursor.continue();
        };
        cursorReq.onerror = () => resolve();
      });

      return deleted;
    } catch {
      return 0;
    }
  }

  async getStats(): Promise<{ count: number; estimatedBytes: number }> {
    try {
      const db = await this.getDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        let count = 0;
        let estimatedBytes = 0;
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) {
            resolve({ count, estimatedBytes });
            return;
          }
          const rec = cursor.value as CacheRecord;
          count++;
          estimatedBytes += rec.byteSize ?? 0;
          cursor.continue();
        };
        cursorReq.onerror = () => resolve({ count: 0, estimatedBytes: 0 });
      });
    } catch {
      return { count: 0, estimatedBytes: 0 };
    }
  }

  async clearAll(): Promise<void> {
    try {
      const db = await this.getDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Ignore
    }
  }
}

export const cacheDb = new TranslationCacheDB();
