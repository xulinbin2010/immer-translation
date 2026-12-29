export function isFileUrl(url?: string): boolean {
  return Boolean(url && /^file:\/\//i.test(url));
}

export function isSupportedPageUrl(url?: string): boolean {
  if (!url || !/^(https?|file):\/\//i.test(url)) return false;
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') {
      return true;
    }
    if (
      u.hostname === 'chromewebstore.google.com' ||
      (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) ||
      (u.hostname === 'microsoftedge.microsoft.com' && u.pathname.startsWith('/addons'))
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getPageDisplayLabel(url?: string): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') {
      const segments = u.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1];
      if (!last) return '本地文件';
      try {
        return decodeURIComponent(last);
      } catch {
        return last;
      }
    }
    return u.hostname;
  } catch {
    return '';
  }
}

export function isMarkdownPath(url?: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return /\.(md|markdown|mdx)$/i.test(u.pathname);
  } catch {
    return /\.(md|markdown|mdx)([?#]|$)/i.test(url);
  }
}

export function isPlainTextPath(url?: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return /\.(md|markdown|mdx|txt|rst|log)$/i.test(u.pathname);
  } catch {
    return /\.(md|markdown|mdx|txt|rst|log)([?#]|$)/i.test(url);
  }
}
