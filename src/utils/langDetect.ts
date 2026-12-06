export interface ScriptProfile {
  latin: number;
  cjk: number;
  kana: number;
  hangul: number;
  cyrillic: number;
  digits: number;
  letterTotal: number;
}

export function detectScriptProfile(text: string): ScriptProfile {
  let latin = 0;
  let cjk = 0;
  let kana = 0;
  let hangul = 0;
  let cyrillic = 0;
  let digits = 0;

  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || (code >= 0x00c0 && code <= 0x024f)) {
      latin++;
    } else if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0xf900 && code <= 0xfaff)
    ) {
      cjk++;
    } else if ((code >= 0x3040 && code <= 0x309f) || (code >= 0x30a0 && code <= 0x30ff)) {
      kana++;
    } else if (code >= 0xac00 && code <= 0xd7af) {
      hangul++;
    } else if (code >= 0x0400 && code <= 0x04ff) {
      cyrillic++;
    } else if (code >= 0x30 && code <= 0x39) {
      digits++;
    }
  }

  return {
    latin,
    cjk,
    kana,
    hangul,
    cyrillic,
    digits,
    letterTotal: latin + cjk + kana + hangul + cyrillic,
  };
}

const URL_ONLY_RE = /^(https?:\/\/|mailto:|www\.)\S+$/i;
const PATH_OR_VERSION_RE = /^[vV]?\d+(\.\d+){1,4}(-[\w.]+)?$|^(\/[\w.-]+)+$/;
const PLACEHOLDER_ONLY_RE = /^(\{\{\d+\}\}|\[\[\d+\]\]|\[\[\/\d+\]\]|\s)+$/;

/**
 * Determine whether text should be skipped before translating into targetLang.
 */
export function shouldSkipTranslation(rawText: string, targetLang: string): boolean {
  const cleaned = rawText
    .replace(/\{\{\d+\}\}/g, ' ')
    .replace(/\[\[\/?\d+\]\]/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) return true;
  if (PLACEHOLDER_ONLY_RE.test(rawText.trim())) return true;
  if (URL_ONLY_RE.test(cleaned)) return true;
  if (PATH_OR_VERSION_RE.test(cleaned)) return true;

  const profile = detectScriptProfile(cleaned);
  if (profile.letterTotal === 0) return true;

  const normalizedTarget = targetLang.toLowerCase();
  if (normalizedTarget.startsWith('zh')) {
    const cjkRatio = profile.cjk / profile.letterTotal;
    const latinWords = (cleaned.match(/[A-Za-z]+/g) ?? []).length;
    const cjkVsWordRatio = profile.cjk / (profile.cjk + latinWords || 1);
    // Skip paragraphs already written predominantly in Chinese (without Japanese kana),
    // including Chinese technical sentences containing English product/library names.
    if (profile.kana === 0 && (cjkRatio >= 0.55 || (profile.cjk >= 4 && cjkVsWordRatio >= 0.45))) {
      return true;
    }
  } else if (normalizedTarget.startsWith('en')) {
    const latinRatio = profile.latin / profile.letterTotal;
    if (latinRatio >= 0.9 && profile.cjk === 0 && profile.kana === 0 && profile.hangul === 0) {
      return true;
    }
  } else if (normalizedTarget.startsWith('ja')) {
    if (profile.kana > 0 && (profile.kana + profile.cjk) / profile.letterTotal >= 0.65) {
      return true;
    }
  } else if (normalizedTarget.startsWith('ko')) {
    if (profile.hangul / profile.letterTotal >= 0.6) {
      return true;
    }
  }

  return false;
}
