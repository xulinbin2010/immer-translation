export const READER_SHADOW_CSS = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483640;
  display: block;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
}

* {
  box-sizing: border-box;
}

.itr-overlay {
  --itr-bg: #ffffff;
  --itr-surface: rgba(255, 255, 255, 0.9);
  --itr-surface-solid: #f8fafc;
  --itr-border: rgba(15, 23, 42, 0.09);
  --itr-text: #1e293b;
  --itr-text-strong: #0f172a;
  --itr-text-muted: #64748b;
  --itr-code-bg: #f1f5f9;
  --itr-quote-border: #cbd5e1;
  --itr-link: #2563eb;
  --itr-btn-hover: rgba(15, 23, 42, 0.06);
  --itr-btn-active-bg: #2563eb;
  --itr-btn-active-text: #ffffff;
  --itr-pill-bg: rgba(15, 23, 42, 0.06);
  --itr-pill-active-bg: #ffffff;
  --itr-pill-active-text: #2563eb;
  --itr-font-size: 18px;
  --itr-max-width: 760px;

  --it-text-color: #1d5fa7;
  --it-accent-color: #1d5fa7;
  --it-font-family: 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
  --it-font-scale: 0.96;

  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--itr-bg);
  color: var(--itr-text);
  transition: background-color 0.2s ease, color 0.2s ease;
}

.itr-overlay[data-theme='sepia'] {
  --itr-bg: #f6f0e4;
  --itr-surface: rgba(246, 240, 228, 0.92);
  --itr-surface-solid: #ede4d3;
  --itr-border: rgba(91, 70, 54, 0.14);
  --itr-text: #3d3124;
  --itr-text-strong: #261c12;
  --itr-text-muted: #786552;
  --itr-code-bg: #ebe1cf;
  --itr-quote-border: #c9b99b;
  --itr-link: #9a5b13;
  --itr-btn-hover: rgba(91, 70, 54, 0.08);
  --itr-btn-active-bg: #8c5319;
  --itr-btn-active-text: #ffffff;
  --itr-pill-bg: rgba(91, 70, 54, 0.09);
  --itr-pill-active-bg: #fcf9f2;
  --itr-pill-active-text: #8c5319;
}

.itr-overlay[data-theme='dark'] {
  --itr-bg: #12151c;
  --itr-surface: rgba(18, 21, 28, 0.9);
  --itr-surface-solid: #1b202b;
  --itr-border: rgba(148, 163, 184, 0.15);
  --itr-text: #d8dee9;
  --itr-text-strong: #f1f5f9;
  --itr-text-muted: #8b95a7;
  --itr-code-bg: #1c2230;
  --itr-quote-border: #3b4659;
  --itr-link: #60a5fa;
  --itr-btn-hover: rgba(148, 163, 184, 0.12);
  --itr-btn-active-bg: #3b82f6;
  --itr-btn-active-text: #ffffff;
  --itr-pill-bg: rgba(148, 163, 184, 0.12);
  --itr-pill-active-bg: #252c3b;
  --itr-pill-active-text: #93c5fd;
}

.itr-overlay[data-font-size='sm'] {
  --itr-font-size: 16px;
}

.itr-overlay[data-font-size='md'] {
  --itr-font-size: 18px;
}

.itr-overlay[data-font-size='lg'] {
  --itr-font-size: 20px;
}

.itr-overlay[data-width='narrow'] {
  --itr-max-width: 640px;
}

.itr-overlay[data-width='medium'] {
  --itr-max-width: 760px;
}

.itr-overlay[data-width='wide'] {
  --itr-max-width: 920px;
}

/* Top Toolbar */
.itr-toolbar {
  flex-shrink: 0;
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 20px;
  background: var(--itr-surface);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--itr-border);
}

.itr-toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.itr-brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--itr-text-strong);
  white-space: nowrap;
}

.itr-brand-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: #2563eb;
  color: #ffffff;
}

.itr-status-pill {
  font-size: 11px;
  color: var(--itr-text-muted);
  background: var(--itr-pill-bg);
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}

.itr-toolbar-center {
  display: flex;
  align-items: center;
  gap: 8px;
}

.itr-segmented {
  display: inline-flex;
  align-items: center;
  padding: 3px;
  border-radius: 10px;
  background: var(--itr-pill-bg);
  gap: 2px;
}

.itr-seg-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--itr-text-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  padding: 5px 11px;
  border-radius: 7px;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.itr-seg-btn:hover {
  color: var(--itr-text-strong);
}

.itr-seg-btn[data-active='true'] {
  background: var(--itr-pill-active-bg);
  color: var(--itr-pill-active-text);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.itr-toolbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.itr-divider {
  width: 1px;
  height: 18px;
  background: var(--itr-border);
  margin: 0 2px;
}

.itr-theme-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 4px;
}

.itr-theme-dot {
  appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  border: 1.5px solid var(--itr-border);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  padding: 0;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.itr-theme-dot:hover {
  transform: scale(1.08);
}

.itr-theme-dot[data-active='true'] {
  box-shadow: 0 0 0 2px var(--itr-bg), 0 0 0 4px #3b82f6;
}

.itr-icon-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--itr-text-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  height: 30px;
  min-width: 30px;
  padding: 0 8px;
  border-radius: 8px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.itr-icon-btn:hover {
  background: var(--itr-btn-hover);
  color: var(--itr-text-strong);
}

.itr-icon-btn[data-active='true'] {
  background: var(--itr-pill-bg);
  color: var(--itr-pill-active-text);
}

.itr-close-btn {
  appearance: none;
  border: 1px solid var(--itr-border);
  background: transparent;
  color: var(--itr-text);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  height: 30px;
  padding: 0 11px;
  border-radius: 8px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.itr-close-btn:hover {
  background: var(--itr-btn-hover);
  color: var(--itr-text-strong);
}

/* Scrollable Article Viewport */
.itr-scroll {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 36px 24px 96px;
  scroll-behavior: smooth;
}

.itr-container {
  max-width: var(--itr-max-width);
  margin: 0 auto;
  transition: max-width 0.2s ease;
}

.itr-header {
  margin-bottom: 28px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--itr-border);
}

.itr-title {
  margin: 0 0 14px;
  font-size: calc(var(--itr-font-size) * 1.72);
  font-weight: 750;
  line-height: 1.3;
  letter-spacing: -0.015em;
  color: var(--itr-text-strong);
  word-break: break-word;
}

.itr-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  font-size: 13px;
  color: var(--itr-text-muted);
}

.itr-meta-link {
  color: var(--itr-link);
  text-decoration: none;
}

.itr-meta-link:hover {
  text-decoration: underline;
}

/* Article Typography */
.itr-content {
  font-size: var(--itr-font-size);
  line-height: 1.8;
  color: var(--itr-text);
  word-break: break-word;
}

.itr-content h1,
.itr-content h2,
.itr-content h3,
.itr-content h4,
.itr-content h5,
.itr-content h6 {
  color: var(--itr-text-strong);
  font-weight: 700;
  line-height: 1.35;
  margin: 1.65em 0 0.65em;
}

.itr-content h1 { font-size: 1.55em; }
.itr-content h2 { font-size: 1.32em; }
.itr-content h3 { font-size: 1.15em; }
.itr-content h4 { font-size: 1.04em; }

.itr-content p {
  margin: 0 0 1.2em;
}

.itr-content a {
  color: var(--itr-link);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.itr-content ul,
.itr-content ol {
  margin: 0 0 1.25em;
  padding-left: 1.55em;
}

.itr-content li {
  margin-bottom: 0.45em;
}

.itr-content blockquote {
  margin: 1.3em 0;
  padding: 0.4em 0 0.4em 1.1em;
  border-left: 3.5px solid var(--itr-quote-border);
  color: var(--itr-text-muted);
}

.itr-content blockquote > p:last-child {
  margin-bottom: 0;
}

.itr-content pre {
  margin: 1.3em 0;
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--itr-code-bg);
  border: 1px solid var(--itr-border);
  overflow-x: auto;
  font-size: 0.84em;
  line-height: 1.6;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.itr-content code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.88em;
  background: var(--itr-code-bg);
  padding: 0.12em 0.35em;
  border-radius: 5px;
}

.itr-content pre code {
  background: transparent;
  padding: 0;
  font-size: inherit;
}

.itr-content img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 1.2em auto;
  border-radius: 10px;
}

.itr-content figure {
  margin: 1.5em 0;
}

.itr-content figcaption {
  text-align: center;
  font-size: 0.84em;
  color: var(--itr-text-muted);
  margin-top: 0.5em;
}

.itr-content hr {
  border: none;
  border-top: 1px solid var(--itr-border);
  margin: 2em 0;
}

.itr-content table {
  width: 100%;
  border-collapse: collapse;
  margin: 1.4em 0;
  font-size: 0.9em;
  display: block;
  overflow-x: auto;
}

.itr-content th,
.itr-content td {
  border: 1px solid var(--itr-border);
  padding: 8px 12px;
  text-align: left;
}

.itr-content th {
  background: var(--itr-surface-solid);
  color: var(--itr-text-strong);
  font-weight: 600;
}

/* ImmerTranslate Bilingual Rendering Styles (scoped inside Shadow DOM) */
.it-trans-wrapper {
  color: var(--it-text-color);
  font-family: var(--it-font-family);
}

.it-trans-wrapper code,
.it-trans-wrapper kbd,
.it-trans-wrapper var,
.it-trans-wrapper samp {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.it-trans-wrapper a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.it-trans-wrapper.it-block {
  display: block;
  margin-top: 0.38em;
  margin-bottom: 0.25em;
  font-size: calc(1em * var(--it-font-scale));
  line-height: 1.72;
  word-break: break-word;
  font-weight: 450;
}

.itr-title .it-trans-wrapper.it-block {
  font-weight: 700;
  line-height: 1.35;
  margin-top: 0.28em;
}

.it-trans-wrapper.it-inline {
  display: inline;
  margin-left: 0.4em;
  font-size: calc(0.95em * var(--it-font-scale));
}

.it-style-dimmed {
  opacity: 0.96;
}

.it-style-underline {
  border-bottom: 1.5px dashed var(--it-accent-color);
  padding-bottom: 1px;
}

.it-style-blockquote.it-block {
  border-left: 3px solid var(--it-accent-color);
  padding-left: 0.7em;
  opacity: 0.93;
}

.it-style-highlight {
  background: color-mix(in srgb, var(--it-accent-color) 11%, transparent);
  padding: 0.14em 0.38em;
  border-radius: 5px;
}

.it-style-blur-learning {
  filter: blur(4.5px);
  transition: filter 0.18s ease;
  cursor: pointer;
}

.it-style-blur-learning:hover {
  filter: blur(0);
}

.it-loading-dots {
  display: inline-block;
  font-size: 0.85em;
  opacity: 0.55;
  animation: it-pulse 1.3s ease-in-out infinite;
}

@keyframes it-pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 0.8; }
}

.it-error {
  font-size: 0.85em;
  color: #dc2626;
  opacity: 0.92;
}

.it-retry-btn {
  margin-left: 4px;
  padding: 1px 6px;
  border: 1px solid #fca5a5;
  border-radius: 4px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 0.9em;
  cursor: pointer;
}

.it-retry-btn:hover {
  background: #fee2e2;
}

.it-only-translated > [data-it-orig='1'] {
  display: none !important;
}

.it-only-translated > .it-trans-wrapper {
  color: inherit !important;
  opacity: 1;
}

.it-only-translated > .it-trans-wrapper.it-block {
  margin-top: 0;
}

.it-only-translated > .it-trans-wrapper.it-inline {
  margin-left: 0;
}

@media (max-width: 720px) {
  .itr-toolbar {
    padding: 8px 12px;
    flex-wrap: wrap;
    gap: 8px;
  }
  .itr-brand span:last-child,
  .itr-status-pill {
    display: none;
  }
  .itr-scroll {
    padding: 22px 16px 72px;
  }
}
`;
