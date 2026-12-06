import { describe, expect, it } from 'vitest';
import {
  findActiveCueIndex,
  mergeSubtitleCues,
  parseTimedTextPayload,
} from '../youtubeSubtitleParser';

describe('youtubeSubtitleParser', () => {
  it('parses json3 timedtext and filters noise cues', () => {
    const json3 = JSON.stringify({
      events: [
        { tStartMs: 500, dDurationMs: 1200, segs: [{ utf8: '[Music]' }] },
        { tStartMs: 2000, dDurationMs: 1500, segs: [{ utf8: 'Hello ' }, { utf8: 'everyone,' }] },
        { tStartMs: 3600, dDurationMs: 1800, segs: [{ utf8: 'welcome to the channel.' }] },
      ],
    });

    const raw = parseTimedTextPayload(json3);
    expect(raw).toHaveLength(2);
    expect(raw[0].text).toBe('Hello everyone,');

    const merged = mergeSubtitleCues(raw);
    expect(merged).toHaveLength(1);
    expect(merged[0].text).toBe('Hello everyone, welcome to the channel.');
    expect(merged[0].startMs).toBe(2000);
    expect(merged[0].endMs).toBe(5400);
  });

  it('parses XML timedtext and decodes HTML entities', () => {
    const xml = `<transcript><text start="1.5" dur="2.0">What&amp;#39;s up &amp; welcome.</text><text start="5.0" dur="2.0">Second sentence.</text></transcript>`;
    const raw = parseTimedTextPayload(xml);
    expect(raw).toHaveLength(2);
    expect(raw[0].text).toBe("What's up & welcome.");

    const merged = mergeSubtitleCues(raw);
    expect(merged).toHaveLength(2);
    expect(findActiveCueIndex(merged, 2200)).toBe(0);
    expect(findActiveCueIndex(merged, 4000)).toBe(-1);
    expect(findActiveCueIndex(merged, 5500)).toBe(1);
  });
});
