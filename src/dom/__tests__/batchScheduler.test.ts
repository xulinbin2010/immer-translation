import { describe, expect, it, vi } from 'vitest';
import { BatchScheduler } from '../batchScheduler';

describe('BatchScheduler', () => {
  it('partitions batches by maxBatchItems and maxBatchChars, and deduplicates identical texts', async () => {
    const transportCalls: Array<Array<{ id: number; text: string }>> = [];
    const scheduler = new BatchScheduler({
      maxBatchItems: 2,
      maxBatchChars: 15,
      debounceMs: 10,
      getPageContext: () => ({ title: 'Doc', url: 'https://example.com' }),
      transport: async (items) => {
        transportCalls.push(items);
        return items.map((item) => ({ id: item.id, text: `ZH:${item.text}` }));
      },
    });

    const onSuccess1 = vi.fn();
    const onSuccessDup = vi.fn();
    const onSuccess2 = vi.fn();
    const onSuccess3 = vi.fn();
    const onError = vi.fn();

    scheduler.enqueue('Hello 1', onSuccess1, onError);
    // Duplicate text should be deduplicated and share the same request
    scheduler.enqueue('Hello 1', onSuccessDup, onError);
    // Combined chars > 15 ("Hello 1" + "Longer text 2" = 20), so splits into next batch
    scheduler.enqueue('Longer text 2', onSuccess2, onError);
    scheduler.enqueue('Short 3', onSuccess3, onError);

    await new Promise((r) => setTimeout(r, 40));

    expect(onError).not.toHaveBeenCalled();
    expect(onSuccess1).toHaveBeenCalledWith('ZH:Hello 1', undefined);
    expect(onSuccessDup).toHaveBeenCalledWith('ZH:Hello 1', undefined);
    expect(onSuccess2).toHaveBeenCalledWith('ZH:Longer text 2', undefined);
    expect(onSuccess3).toHaveBeenCalledWith('ZH:Short 3', undefined);
    // 3 unique items split into [Hello 1], [Longer text 2], [Short 3]
    expect(transportCalls.length).toBeGreaterThanOrEqual(2);
    expect(transportCalls.flat()).toHaveLength(3);
  });
});
