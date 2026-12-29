import { defineConfig } from 'wxt';
import pkg from './package.json';

export default defineConfig({
  outDir: 'dist',
  extensionApi: 'chrome',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'ImmerTranslate',
    description: 'Personal bilingual webpage, YouTube subtitle, selection & input AI translator',
    version: pkg.version,
    permissions: ['storage', 'activeTab', 'contextMenus', 'scripting'],
    host_permissions: ['<all_urls>'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: 'ImmerTranslate',
      default_icon: {
        16: 'icon/inactive-16.png',
        32: 'icon/inactive-32.png',
        48: 'icon/inactive-48.png',
        128: 'icon/inactive-128.png',
      },
    },
    commands: {
      'toggle-reader-mode': {
        suggested_key: {
          default: 'Alt+R',
        },
        description: '开启或退出双语阅读模式',
      },
    },
  },
});
