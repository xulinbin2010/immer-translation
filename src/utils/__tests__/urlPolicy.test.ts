import { describe, expect, it } from 'vitest';
import {
  getPageDisplayLabel,
  isFileUrl,
  isMarkdownPath,
  isPlainTextPath,
  isSupportedPageUrl,
} from '../urlPolicy';

describe('urlPolicy', () => {
  it('allows http, https, and file URLs while rejecting browser system pages and webstores', () => {
    expect(isSupportedPageUrl('https://example.com/article')).toBe(true);
    expect(isSupportedPageUrl('http://localhost:3000/README.md')).toBe(true);
    expect(isSupportedPageUrl('file:///Users/alice/notes/guide.md')).toBe(true);

    expect(isSupportedPageUrl(undefined)).toBe(false);
    expect(isSupportedPageUrl('')).toBe(false);
    expect(isSupportedPageUrl('chrome://extensions/')).toBe(false);
    expect(isSupportedPageUrl('chrome-extension://abcdef/popup.html')).toBe(false);
    expect(isSupportedPageUrl('about:blank')).toBe(false);
    expect(isSupportedPageUrl('https://chromewebstore.google.com/detail/foo')).toBe(false);
    expect(isSupportedPageUrl('https://chrome.google.com/webstore/category/extensions')).toBe(false);
    expect(isSupportedPageUrl('https://microsoftedge.microsoft.com/addons/detail/foo')).toBe(false);
  });

  it('detects file URLs and builds friendly display labels', () => {
    expect(isFileUrl('file:///Users/alice/Documents/%E6%B5%8B%E8%AF%95.md')).toBe(true);
    expect(isFileUrl('https://example.com/a.md')).toBe(false);

    expect(getPageDisplayLabel('file:///Users/alice/Documents/%E6%B5%8B%E8%AF%95.md')).toBe('测试.md');
    expect(getPageDisplayLabel('file:///Users/alice/README.md')).toBe('README.md');
    expect(getPageDisplayLabel('https://docs.example.com/guide')).toBe('docs.example.com');
  });

  it('detects markdown and plain text extensions', () => {
    expect(isMarkdownPath('file:///tmp/notes.md')).toBe(true);
    expect(isMarkdownPath('https://raw.githubusercontent.com/org/repo/main/README.MARKDOWN')).toBe(true);
    expect(isMarkdownPath('file:///tmp/notes.txt')).toBe(false);

    expect(isPlainTextPath('file:///tmp/notes.txt')).toBe(true);
    expect(isPlainTextPath('file:///tmp/notes.md')).toBe(true);
    expect(isPlainTextPath('https://example.com/index.html')).toBe(false);
  });
});
