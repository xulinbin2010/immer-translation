import { defineConfig } from 'wxt';

export default defineConfig({
  outDir: 'dist',
  extensionApi: 'chrome',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'ImmerTranslate',
    description: 'Personal bilingual webpage, YouTube subtitle, selection & input AI translator',
    version: '1.0.1',
    permissions: ['storage', 'activeTab', 'contextMenus'],
    host_permissions: ['<all_urls>'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    commands: {
      'toggle-page-translate': {
        suggested_key: {
          default: 'Alt+A',
        },
        description: 'Toggle bilingual translation on current page',
      },
      'toggle-display-mode': {
        suggested_key: {
          default: 'Alt+Shift+A',
        },
        description: 'Toggle bilingual / translated-only mode',
      },
    },
  },
});
