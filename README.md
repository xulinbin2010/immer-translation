# ImmerTranslate

一个轻量、免费、可自备 API Key（BYOK）的个人沉浸式双语翻译 Chrome 扩展（Manifest V3），涵盖网页双语对照、YouTube 视频双语字幕、划词 AI 语境解释与输入框三连空格翻译。

## 核心特性

- **网页双语对照翻译**
  - 视口懒加载（`IntersectionObserver`）+ 相邻段落合并批处理 + 页面标题上下文注入，显著节省 Token。
  - XSS 安全的行内标签保护：自动保留 `<code>`、数学公式（KaTeX / MathJax）、`<a>` 链接与加粗样式。
  - 独立译文色彩与中文字体：默认 **知性蓝 + 现代无衬线**，内置 5 套护眼配色（含自定义取色器）与宋体/楷体/圆体字体；根据网页背景亮度自动适配深浅模式；「仅看译文」模式下自动回归网页原正文色。
  - 内置主流英文技术/资讯站点精细规则：GitHub、X/Twitter、Reddit、Hacker News、Substack、Medium、MDN、Wikipedia、arXiv。
- **YouTube 网页双语字幕**
  - 播放器右下角一键「双语」开关，自动对零散 ASR 字幕合句断句。
  - 兼容全屏与剧场模式，支持纵向拖拽位置，译文与英文原文分色分层，滑动窗口预翻译并自动命中本地缓存。
- **划词翻译 & AI 语境解释**
  - 选中网页文字弹出迷你图标，展开双 Tab 卡片：**「译文 + 复制 + 朗读」** 与 **「AI 语境词义解释」**（自动携带所在完整句子分析）。
- **输入框三连空格翻译**
  - 在任意输入框、评论区或富文本编辑器（ChatGPT / X / GitHub 等）输入中文后连按三下空格（`Space × 3`），原地替换为目标外语并支持一键撤销。
- **扩展栏动态状态图标**
  - 原文状态显示淡色图标，翻译中/已翻译标签页自动亮起正常蓝色图标，一眼区分当前页面状态。
- **多协议 AI 引擎 + 免费兜底**
  - 原生支持 **OpenAI 兼容协议**（OpenAI / DeepSeek / OpenRouter / 阿里云百炼 / 本地 Ollama）、**Anthropic Claude API**、**Google Gemini API**，支持多套预设一键切换与连通性测试。
  - 内置 **Google 免费翻译** 与 **微软 Edge 免费翻译**，零配置开箱即用。
- **本地缓存与隐私优先**
  - IndexedDB 本地翻译缓存（上限 10,000 条、30 天自动淘汰），重复阅读零消耗秒出。
  - 所有配置、术语表、Prompt 与 API Key 仅存储在本地 `chrome.storage.local`，支持脱敏 JSON 一键导出/导入。

## 快速安装（普通用户）

1. 前往 [GitHub Releases](https://github.com/xulinbin2010/immer-translation/releases) 下载最新版本的 `.zip` 安装包（如 `immer-translation-<version>-chrome.zip`）。
2. 将下载的 `.zip` 文件解压到本地文件夹。
3. 打开 Chrome 浏览器，在地址栏输入 `chrome://extensions/`。
4. 打开右上角 **「开发者模式」**。
5. 点击左上角 **「加载已解压的扩展程序」**，选择刚刚解压出来的文件夹即可使用。

## 日常交互方式

以极简点击为主，不占用浏览器全局快捷键，零干扰：
- **工具栏扩展图标**：点击一键翻译/还原网页、切换「双语 / 仅看译文」、切换配色/引擎、管理站点黑白名单、开关 YouTube 字幕；图标会在「原文淡色 / 已翻译亮色」间自动切换。
- **YouTube 播放器按钮**：播放器右下角直接点击 **「双语」** 开启或关闭双语字幕。
- **输入框三连空格**：唯一保留的快捷键——在任意输入框输入中文后 **连按 3 次空格**，原地翻译成外语并支持一键撤销。

## 支持的模型与服务商

| 协议类型 | 典型服务商 | 说明 |
| :--- | :--- | :--- |
| `openai-compatible` | OpenAI / DeepSeek / 阿里云百炼 / OpenRouter / Ollama | 支持自定义 Base URL、Header 与模型名 |
| `claude` | Anthropic Claude | 原生 Messages API |
| `gemini` | Google Gemini | 原生 `generateContent` API（Header 鉴权） |
| `google-free` | Google 免费翻译 | 零配置开箱即用（默认） |
| `microsoft-free` | 微软 Edge 免费翻译 | 零配置开箱即用，原生支持批量翻译 |

## 本地开发与构建

要求 Node.js >= 20、pnpm >= 9：

```bash
pnpm install
pnpm dev        # 启动 WXT 开发模式（热更新）
pnpm typecheck  # TypeScript 类型检查
pnpm test       # 运行 Vitest 单元测试
pnpm build      # 构建生产产物到 dist/chrome-mv3/
pnpm zip        # 构建并打包发布用 .zip 到 dist/
```

## 隐私声明

所有 API Key、自定义 Prompt、术语表与翻译缓存均仅保存在你自己的本机浏览器中（`chrome.storage.local` 与 IndexedDB），扩展只在你主动触发翻译时直接向你所配置的翻译服务商发起请求，没有任何第三方统计或远程上报。

## License

[MIT](./LICENSE)
