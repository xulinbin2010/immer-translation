export const EXTENSION_RELOAD_MESSAGE = '扩展刚更新，请刷新当前页面后继续使用';

export function isExtensionContextValid(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
}

export function isContextInvalidatedError(err: unknown): boolean {
  if (!isExtensionContextValid()) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /Extension context invalidated|context invalidated/i.test(msg);
}

export function formatRuntimeError(err: unknown): string {
  if (isContextInvalidatedError(err)) {
    return EXTENSION_RELOAD_MESSAGE;
  }
  return err instanceof Error ? err.message : String(err);
}
