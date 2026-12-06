import type { BatchTranslationItem, PageContext } from '../types/translation';

export interface ScheduledTask {
  id: number;
  text: string;
  onSuccess: (translatedText: string, cached?: boolean) => void;
  onError: (error: string) => void;
}

export type BatchTransport = (
  items: BatchTranslationItem[],
  pageContext: PageContext
) => Promise<Array<{ id: number; text: string; cached?: boolean }>>;

export interface BatchSchedulerOptions {
  maxBatchItems: number;
  maxBatchChars: number;
  debounceMs?: number;
  getPageContext: () => PageContext;
  transport: BatchTransport;
}

export class BatchScheduler {
  private nextId = 1;
  private queue: ScheduledTask[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflightByText = new Map<string, Array<(res: { text: string; cached?: boolean } | null, err?: string) => void>>();
  private disposed = false;

  constructor(private options: BatchSchedulerOptions) {}

  updateLimits(maxBatchItems: number, maxBatchChars: number): void {
    this.options.maxBatchItems = Math.max(1, maxBatchItems);
    this.options.maxBatchChars = Math.max(200, maxBatchChars);
  }

  enqueue(
    text: string,
    onSuccess: (translatedText: string, cached?: boolean) => void,
    onError: (error: string) => void
  ): void {
    if (this.disposed) return;

    // Deduplicate identical texts currently in-flight
    const existingWaiters = this.inflightByText.get(text);
    if (existingWaiters) {
      existingWaiters.push((res, err) => {
        if (err || !res) onError(err || 'Translation failed');
        else onSuccess(res.text, res.cached);
      });
      return;
    }

    const id = this.nextId++;
    this.inflightByText.set(text, [
      (res, err) => {
        if (err || !res) onError(err || 'Translation failed');
        else onSuccess(res.text, res.cached);
      },
    ]);

    this.queue.push({
      id,
      text,
      onSuccess: () => {},
      onError: () => {},
    });

    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.options.debounceMs ?? 120);
  }

  async flush(): Promise<void> {
    if (this.disposed || this.queue.length === 0) return;

    const batches = this.partitionQueue(this.queue);
    this.queue = [];

    const pageContext = this.options.getPageContext();

    await Promise.all(
      batches.map(async (batch) => {
        try {
          const items = batch.map((t) => ({ id: t.id, text: t.text }));
          const results = await this.options.transport(items, pageContext);
          const resultMap = new Map(results.map((r) => [r.id, r]));

          for (const task of batch) {
            const waiters = this.inflightByText.get(task.text) ?? [];
            this.inflightByText.delete(task.text);
            const found = resultMap.get(task.id);
            if (found && found.text) {
              for (const w of waiters) w({ text: found.text, cached: found.cached });
            } else {
              for (const w of waiters) w(null, 'Empty translation result');
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          for (const task of batch) {
            const waiters = this.inflightByText.get(task.text) ?? [];
            this.inflightByText.delete(task.text);
            for (const w of waiters) w(null, msg);
          }
        }
      })
    );
  }

  partitionQueue(tasks: ScheduledTask[]): ScheduledTask[][] {
    const batches: ScheduledTask[][] = [];
    let current: ScheduledTask[] = [];
    let currentChars = 0;

    for (const task of tasks) {
      const len = task.text.length;
      const exceedsCount = current.length >= this.options.maxBatchItems;
      const exceedsChars = current.length > 0 && currentChars + len > this.options.maxBatchChars;

      if (exceedsCount || exceedsChars) {
        batches.push(current);
        current = [];
        currentChars = 0;
      }

      current.push(task);
      currentChars += len;
    }

    if (current.length > 0) {
      batches.push(current);
    }

    return batches;
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.queue = [];
    this.inflightByText.clear();
  }
}
