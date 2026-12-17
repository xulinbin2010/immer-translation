import { describe, expect, it } from 'vitest';
import {
  findActiveCueIndex,
  mergeSubtitleCues,
  normalizeLiveCaptionText,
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

  it('parses TTML timedtext with begin/end and begin/dur timestamps', () => {
    const ttml = `<tt><body><div><p begin="00:00:01.200" end="00:00:03.400">Live stream starting now.</p><p begin="4.5s" dur="2.0s">Welcome everyone!</p></div></body></tt>`;
    const raw = parseTimedTextPayload(ttml);
    expect(raw).toHaveLength(2);
    expect(raw[0]).toEqual({
      startMs: 1200,
      endMs: 3400,
      text: 'Live stream starting now.',
    });
    expect(raw[1]).toEqual({
      startMs: 4500,
      endMs: 6500,
      text: 'Welcome everyone!',
    });
  });

  it('parses WebVTT payloads', () => {
    const vtt = [
      'WEBVTT',
      '',
      '00:00:01.000 --> 00:00:03.500 align:start',
      'Hello live viewers',
      '',
      '00:00:04.000 --> 00:00:06.000',
      '[Applause]',
      '',
      '00:00:06.500 --> 00:00:08.000',
      'Thanks for joining!',
    ].join('\n');

    const raw = parseTimedTextPayload(vtt);
    expect(raw).toHaveLength(2);
    expect(raw[0]).toEqual({
      startMs: 1000,
      endMs: 3500,
      text: 'Hello live viewers',
    });
    expect(raw[1]).toEqual({
      startMs: 6500,
      endMs: 8000,
      text: 'Thanks for joining!',
    });
  });

  it('normalizes live DOM caption text and strips noise-only captions', () => {
    expect(normalizeLiveCaptionText('  Hello   world \n from live  ')).toBe('Hello world from live');
    expect(normalizeLiveCaptionText('[Music] ♪')).toBe('');
    expect(normalizeLiveCaptionText('   ')).toBe('');
  });
});
