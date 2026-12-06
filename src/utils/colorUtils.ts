import {
  COLOR_PRESETS,
  FONT_FAMILY_PRESETS,
  type DisplaySettings,
} from '../types/config';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseRgbColor(cssColor: string): RgbColor | null {
  if (!cssColor) return null;
  const trimmed = cssColor.trim();
  const match = trimmed.match(
    /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+%?))?\s*\)$/i
  );
  if (!match) return null;

  const r = Math.max(0, Math.min(255, Number(match[1])));
  const g = Math.max(0, Math.min(255, Number(match[2])));
  const b = Math.max(0, Math.min(255, Number(match[3])));
  let a = 1;
  if (match[4] !== undefined) {
    a = match[4].endsWith('%') ? parseFloat(match[4]) / 100 : Number(match[4]);
    a = Math.max(0, Math.min(1, Number.isFinite(a) ? a : 1));
  }
  return { r, g, b, a };
}

export function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function detectPageDarkBackground(doc: Document = document): boolean {
  const candidates: Array<Element | null> = [doc.body, doc.documentElement];
  for (const el of candidates) {
    if (!el || typeof window === 'undefined' || !window.getComputedStyle) continue;
    const bg = window.getComputedStyle(el).backgroundColor;
    const parsed = parseRgbColor(bg);
    if (parsed && parsed.a > 0.1) {
      return relativeLuminance(parsed.r, parsed.g, parsed.b) < 0.42;
    }
  }

  const root = doc.documentElement;
  if (root) {
    const colorMode = root.getAttribute('data-color-mode') || root.getAttribute('data-theme');
    if (colorMode === 'dark') return true;
    if (colorMode === 'light') return false;
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  h /= 6;
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  const toHex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Derive a high-contrast readable color for dark backgrounds from any custom hex color.
 */
export function deriveDarkModeColor(hex: string): string {
  const rgb = parseHexColor(hex);
  if (!rgb) return '#7dd3fc';
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const nextL = Math.max(l, 0.74);
  const nextS = s > 0.08 ? Math.max(s, 0.45) : s;
  return hslToHex(h, Math.min(1, nextS), Math.min(0.92, nextL));
}

export interface ResolvedAppearance {
  textColor: string;
  lightTextColor: string;
  darkTextColor: string;
  ytTransColor: string;
  accentColor: string;
  fontFamilyCss: string;
}

export function resolveTranslationAppearance(
  display: DisplaySettings,
  isDarkPage: boolean
): ResolvedAppearance {
  const fontPreset = FONT_FAMILY_PRESETS[display.fontFamily] ?? FONT_FAMILY_PRESETS.sans;

  if (display.colorPreset === 'custom') {
    const light = parseHexColor(display.customTextColor) ? display.customTextColor : '#1d5fa7';
    const dark = deriveDarkModeColor(light);
    const active = isDarkPage ? dark : light;
    return {
      textColor: active,
      lightTextColor: light,
      darkTextColor: dark,
      ytTransColor: dark,
      accentColor: display.accentColor || active,
      fontFamilyCss: fontPreset.css,
    };
  }

  const preset = COLOR_PRESETS[display.colorPreset] ?? COLOR_PRESETS['ocean-blue'];
  const active = isDarkPage ? preset.dark : preset.light;
  return {
    textColor: active,
    lightTextColor: preset.light,
    darkTextColor: preset.dark,
    ytTransColor: preset.yt,
    accentColor: display.accentColor && display.accentColor !== '#3b82f6' ? display.accentColor : active,
    fontFamilyCss: fontPreset.css,
  };
}
