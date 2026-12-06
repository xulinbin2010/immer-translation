import type { EnginePreset } from '../types/config';
import type { ITranslationEngine } from './base';
import { ClaudeEngine } from './claude';
import { GeminiEngine } from './gemini';
import { GoogleFreeEngine } from './googleFree';
import { MicrosoftFreeEngine } from './microsoftFree';
import { OpenAICompatibleEngine } from './openai';

export function createEngine(preset: EnginePreset): ITranslationEngine {
  switch (preset.type) {
    case 'openai-compatible':
      return new OpenAICompatibleEngine(preset);
    case 'claude':
      return new ClaudeEngine(preset);
    case 'gemini':
      return new GeminiEngine(preset);
    case 'google-free':
      return new GoogleFreeEngine(preset);
    case 'microsoft-free':
      return new MicrosoftFreeEngine(preset);
  }
}

class Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private limit: number) {}

  setLimit(limit: number): void {
    this.limit = Math.max(1, limit);
  }

  async acquire<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

const presetSemaphores = new Map<string, Semaphore>();

export function runWithPresetConcurrency<T>(
  preset: EnginePreset,
  task: () => Promise<T>
): Promise<T> {
  let sem = presetSemaphores.get(preset.id);
  if (!sem) {
    sem = new Semaphore(preset.maxConcurrency);
    presetSemaphores.set(preset.id, sem);
  } else {
    sem.setLimit(preset.maxConcurrency);
  }
  return sem.acquire(task);
}
