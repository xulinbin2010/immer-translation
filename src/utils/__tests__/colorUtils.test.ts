import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../types/config';
import {
  deriveDarkModeColor,
  detectPageDarkBackground,
  parseRgbColor,
  relativeLuminance,
  resolveTranslationAppearance,
} from '../colorUtils';

describe('colorUtils', () => {
  it('parses rgb/rgba strings and calculates WCAG relative luminance', () => {
    expect(parseRgbColor('rgb(255, 255, 255)')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseRgbColor('rgba(13, 17, 23, 0.9)')).toEqual({ r: 13, g: 17, b: 23, a: 0.9 });
    expect(parseRgbColor('rgba(0, 0, 0, 0)')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1, 3);
    expect(relativeLuminance(13, 17, 23)).toBeLessThan(0.02);
  });

  it('detects dark vs light webpage background accurately', () => {
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    expect(detectPageDarkBackground(document)).toBe(false);

    document.body.style.backgroundColor = 'rgb(13, 17, 23)';
    expect(detectPageDarkBackground(document)).toBe(true);

    // Transparent body falls back to html data-color-mode
    document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    document.documentElement.setAttribute('data-color-mode', 'dark');
    expect(detectPageDarkBackground(document)).toBe(true);
    document.documentElement.removeAttribute('data-color-mode');
  });

  it('brightens dark custom hex colors for dark backgrounds', () => {
    const brightened = deriveDarkModeColor('#1d5fa7');
    const match = brightened.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    expect(match).not.toBeNull();
    const lum = relativeLuminance(
      parseInt(match![1], 16),
      parseInt(match![2], 16),
      parseInt(match![3], 16)
    );
    expect(lum).toBeGreaterThan(0.35);
  });

  it('resolves preset and custom colors for light vs dark pages', () => {
    const light = resolveTranslationAppearance(DEFAULT_CONFIG.display, false);
    const dark = resolveTranslationAppearance(DEFAULT_CONFIG.display, true);
    expect(light.textColor).toBe('#1d5fa7');
    expect(dark.textColor).toBe('#7dd3fc');
    expect(light.ytTransColor).toBe('#7dd3fc');
    expect(light.fontFamilyCss).toContain('PingFang SC');

    const custom = resolveTranslationAppearance(
      {
        ...DEFAULT_CONFIG.display,
        colorPreset: 'custom',
        customTextColor: '#0f766e',
        fontFamily: 'kai',
      },
      true
    );
    expect(custom.lightTextColor).toBe('#0f766e');
    expect(custom.textColor).not.toBe('#0f766e');
    expect(custom.fontFamilyCss).toContain('Kaiti SC');
  });
});
