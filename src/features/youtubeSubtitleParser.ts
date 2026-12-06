import type { SubtitleCue } from '../types/translation';

export interface RawSubtitleCue {
  startMs: number;
  endMs: number;
  text: string;
  isNewLine?: boolean;
}

const NOISE_ONLY_RE = /^(\[[^\]]+\]|\([^\)]+\)|♪+|🎵+|\s)+$/;
const SENTENCE_END_RE = /[.?!。？！…]$/;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function cleanCueText(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseTimedTextPayload(rawBody: string): RawSubtitleCue[] {
  const trimmed = rawBody.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{')) {
    return parseJson3(trimmed);
  }
  if (trimmed.startsWith('<')) {
    return parseXmlTimedText(trimmed);
  }
  return [];
}

function parseJson3(rawBody: string): RawSubtitleCue[] {
  try {
    const data = JSON.parse(rawBody) as {
      events?: Array<{
        tStartMs?: number;
        dDurationMs?: number;
        segs?: Array<{ utf8?: string }>;
      }>;
    };
    if (!Array.isArray(data.events)) return [];

    const cues: RawSubtitleCue[] = [];
    for (const ev of data.events) {
      if (typeof ev.tStartMs !== 'number' || !Array.isArray(ev.segs)) continue;
      const joined = ev.segs.map((s) => s.utf8 ?? '').join('');
      const text = cleanCueText(joined);
      if (!text || NOISE_ONLY_RE.test(text)) continue;

      const startMs = ev.tStartMs;
      const dur = typeof ev.dDurationMs === 'number' && ev.dDurationMs > 0 ? ev.dDurationMs : 2500;
      cues.push({
        startMs,
        endMs: startMs + dur,
        text,
      });
    }
    return cues;
  } catch {
    return [];
  }
}

function parseXmlTimedText(rawBody: string): RawSubtitleCue[] {
  const cues: RawSubtitleCue[] = [];

  // Format 1: <transcript><text start="1.2" dur="3.4">...</text></transcript>
  const textTagRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = textTagRe.exec(rawBody)) !== null) {
    const attrs = match[1];
    const startMatch = attrs.match(/\bstart="([^"]+)"/i);
    const durMatch = attrs.match(/\bdur="([^"]+)"/i);
    if (!startMatch) continue;
    const startSec = Number(startMatch[1]);
    const durSec = durMatch ? Number(durMatch[1]) : 2.5;
    if (!Number.isFinite(startSec)) continue;
    const text = cleanCueText(match[2]);
    if (!text || NOISE_ONLY_RE.test(text)) continue;
    cues.push({
      startMs: Math.round(startSec * 1000),
      endMs: Math.round((startSec + (Number.isFinite(durSec) && durSec > 0 ? durSec : 2.5)) * 1000),
      text,
    });
  }
  if (cues.length > 0) return cues;

  // Format 2: <timedtext format="3"><body><p t="1200" d="3400"><s>...</s></p></body></timedtext>
  const pTagRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  while ((match = pTagRe.exec(rawBody)) !== null) {
    const attrs = match[1];
    const tMatch = attrs.match(/\bt="([^"]+)"/i);
    const dMatch = attrs.match(/\bd="([^"]+)"/i);
    if (!tMatch) continue;
    const startMs = Number(tMatch[1]);
    const durMs = dMatch ? Number(dMatch[1]) : 2500;
    if (!Number.isFinite(startMs)) continue;
    const text = cleanCueText(match[2]);
    if (!text || NOISE_ONLY_RE.test(text)) continue;
    cues.push({
      startMs,
      endMs: startMs + (Number.isFinite(durMs) && durMs > 0 ? durMs : 2500),
      text,
    });
  }

  return cues;
}

/**
 * Merge choppy YouTube ASR cues into natural sentence-level bilingual segments.
 */
export function mergeSubtitleCues(rawCues: RawSubtitleCue[]): SubtitleCue[] {
  if (rawCues.length === 0) return [];

  const sorted = [...rawCues].sort((a, b) => a.startMs - b.startMs);
  const merged: SubtitleCue[] = [];

  let currentStart = sorted[0].startMs;
  let currentEnd = sorted[0].endMs;
  let parts: string[] = [sorted[0].text];

  const flush = () => {
    const text = parts.join(' ').replace(/\s+/g, ' ').trim();
    if (text && !NOISE_ONLY_RE.test(text)) {
      merged.push({
        id: `cue-${merged.length}`,
        startMs: currentStart,
        endMs: Math.max(currentEnd, currentStart + 800),
        text,
      });
    }
  };

  for (let i = 1; i < sorted.length; i++) {
    const cue = sorted[i];
    const prevCombined = parts.join(' ').trim();
    const gapMs = cue.startMs - currentEnd;
    const totalDuration = cue.endMs - currentStart;

    // Deduplicate overlapping identical rolling ASR fragments
    if (parts[parts.length - 1] === cue.text) {
      currentEnd = Math.max(currentEnd, cue.endMs);
      continue;
    }

    const shouldBreak =
      SENTENCE_END_RE.test(prevCombined) ||
      gapMs > 800 ||
      prevCombined.length + cue.text.length + 1 > 110 ||
      totalDuration > 6000;

    if (shouldBreak) {
      flush();
      currentStart = cue.startMs;
      currentEnd = cue.endMs;
      parts = [cue.text];
    } else {
      parts.push(cue.text);
      currentEnd = Math.max(currentEnd, cue.endMs);
    }
  }

  flush();

  // Clamp overlapping end times so binary search stays unambiguous
  for (let i = 0; i < merged.length - 1; i++) {
    if (merged[i].endMs > merged[i + 1].startMs) {
      merged[i].endMs = merged[i + 1].startMs;
    }
  }

  return merged;
}

export function findActiveCueIndex(cues: SubtitleCue[], currentTimeMs: number): number {
  if (cues.length === 0) return -1;
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (currentTimeMs < cue.startMs) {
      hi = mid - 1;
    } else if (currentTimeMs > cue.endMs) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return -1;
}
