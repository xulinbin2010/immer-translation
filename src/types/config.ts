import { z } from 'zod';

export const EngineTypeSchema = z.enum([
  'openai-compatible',
  'claude',
  'gemini',
  'google-free',
  'microsoft-free',
]);

export type EngineType = z.infer<typeof EngineTypeSchema>;

export const EnginePresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: EngineTypeSchema,
  apiKey: z.string(),
  baseUrl: z.string(),
  model: z.string(),
  temperature: z.number().min(0).max(2),
  maxTokens: z.number().int().min(128).max(32768),
  maxConcurrency: z.number().int().min(1).max(12),
  maxBatchChars: z.number().int().min(200).max(12000),
  maxBatchItems: z.number().int().min(1).max(20),
  customHeaders: z.record(z.string()).optional(),
});

export type EnginePreset = z.infer<typeof EnginePresetSchema>;

export const PromptTemplateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  systemPrompt: z.string().min(1),
  userPromptTemplate: z.string().min(1),
  builtin: z.boolean().optional(),
});

export type PromptTemplate = z.infer<typeof PromptTemplateSchema>;

export const GlossaryEntrySchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  caseSensitive: z.boolean(),
  enabled: z.boolean(),
});

export type GlossaryEntry = z.infer<typeof GlossaryEntrySchema>;

export const DisplayStyleSchema = z.enum([
  'dimmed',
  'underline',
  'blockquote',
  'highlight',
  'blur-learning',
]);

export type DisplayStyle = z.infer<typeof DisplayStyleSchema>;

export const DisplayModeSchema = z.enum(['bilingual', 'translated-only']);
export type DisplayMode = z.infer<typeof DisplayModeSchema>;

export const TranslationScopeSchema = z.enum(['smart', 'full']);
export type TranslationScope = z.infer<typeof TranslationScopeSchema>;

export const ReaderThemeSchema = z.enum(['auto', 'light', 'sepia', 'dark']);
export type ReaderTheme = z.infer<typeof ReaderThemeSchema>;

export const ReaderFontSizeSchema = z.enum(['sm', 'md', 'lg']);
export type ReaderFontSize = z.infer<typeof ReaderFontSizeSchema>;

export const ReaderWidthSchema = z.enum(['narrow', 'medium', 'wide']);
export type ReaderWidth = z.infer<typeof ReaderWidthSchema>;

export const ReaderSettingsSchema = z.object({
  theme: ReaderThemeSchema.default('auto'),
  fontSize: ReaderFontSizeSchema.default('md'),
  width: ReaderWidthSchema.default('medium'),
});
export type ReaderSettings = z.infer<typeof ReaderSettingsSchema>;

export const ColorPresetIdSchema = z.enum([
  'ocean-blue',
  'jade-green',
  'warm-amber',
  'royal-purple',
  'soft-slate',
  'custom',
]);
export type ColorPresetId = z.infer<typeof ColorPresetIdSchema>;

export const TranslationFontFamilySchema = z.enum([
  'sans',
  'serif',
  'kai',
  'rounded',
  'inherit',
]);
export type TranslationFontFamily = z.infer<typeof TranslationFontFamilySchema>;

export interface ColorPresetMeta {
  id: Exclude<ColorPresetId, 'custom'>;
  label: string;
  light: string;
  dark: string;
  yt: string;
}

export const COLOR_PRESETS: Record<Exclude<ColorPresetId, 'custom'>, ColorPresetMeta> = {
  'ocean-blue': {
    id: 'ocean-blue',
    label: '知性蓝',
    light: '#1d5fa7',
    dark: '#7dd3fc',
    yt: '#7dd3fc',
  },
  'jade-green': {
    id: 'jade-green',
    label: '墨玉绿',
    light: '#0f766e',
    dark: '#5eead4',
    yt: '#5eead4',
  },
  'warm-amber': {
    id: 'warm-amber',
    label: '暖琥珀',
    light: '#9a5b13',
    dark: '#fcd34d',
    yt: '#fde047',
  },
  'royal-purple': {
    id: 'royal-purple',
    label: '典雅紫',
    light: '#6d28d9',
    dark: '#c4b5fd',
    yt: '#c4b5fd',
  },
  'soft-slate': {
    id: 'soft-slate',
    label: '柔和灰',
    light: '#475569',
    dark: '#cbd5e1',
    yt: '#fde047',
  },
};

export interface FontFamilyPresetMeta {
  id: TranslationFontFamily;
  label: string;
  css: string;
}

export const FONT_FAMILY_PRESETS: Record<TranslationFontFamily, FontFamilyPresetMeta> = {
  sans: {
    id: 'sans',
    label: '现代无衬线（苹方 / 微软雅黑）',
    css: "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif",
  },
  serif: {
    id: 'serif',
    label: '书卷衬线（华文宋体）',
    css: "'Songti SC', 'STSong', 'Noto Serif SC', 'SimSun', Georgia, serif",
  },
  kai: {
    id: 'kai',
    label: '批注手写（华文楷体）',
    css: "'Kaiti SC', 'STKaiti', 'KaiTi', 'BiauKai', serif",
  },
  rounded: {
    id: 'rounded',
    label: '温润圆体（华文圆体）',
    css: "'Yuanti SC', 'STYuanti', 'PingFang SC', sans-serif",
  },
  inherit: {
    id: 'inherit',
    label: '跟随网页原字体',
    css: 'inherit',
  },
};

export const SiteRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  hostnamePattern: z.string().min(1),
  includeSelectors: z.array(z.string()),
  excludeSelectors: z.array(z.string()),
  enabled: z.boolean(),
});

export type SiteRule = z.infer<typeof SiteRuleSchema>;

export const InteractionSettingsSchema = z.object({
  selectionPopup: z.object({
    enabled: z.boolean(),
    showMiniIcon: z.boolean(),
  }),
  inputTranslate: z.object({
    enabled: z.boolean(),
    targetLang: z.string().min(2),
    triggerCount: z.number().int().min(2).max(5),
  }),
  youtubeSubtitles: z.object({
    enabled: z.boolean(),
    autoEnable: z.boolean(),
    displayMode: DisplayModeSchema,
    order: z.enum(['source-first', 'translation-first']),
    fontSize: z.number().int().min(12).max(32),
  }),
});

export type InteractionSettings = z.infer<typeof InteractionSettingsSchema>;

export const DisplaySettingsSchema = z.object({
  mode: DisplayModeSchema,
  scope: TranslationScopeSchema.default('smart'),
  style: DisplayStyleSchema,
  colorPreset: ColorPresetIdSchema.default('ocean-blue'),
  customTextColor: z.string().default('#1d5fa7'),
  fontFamily: TranslationFontFamilySchema.default('sans'),
  accentColor: z.string(),
  fontScale: z.number().min(0.8).max(1.3),
});

export type DisplaySettings = z.infer<typeof DisplaySettingsSchema>;

export const DomainRulesSchema = z.object({
  autoTranslateDomains: z.array(z.string()),
  neverTranslateDomains: z.array(z.string()),
  customSiteRules: z.array(SiteRuleSchema),
});

export type DomainRules = z.infer<typeof DomainRulesSchema>;

export const AppConfigSchema = z.object({
  version: z.number().int(),
  targetLang: z.string().min(2),
  sourceLang: z.string().min(2),
  activePresetId: z.string().min(1),
  activePromptId: z.string().min(1),
  presets: z.array(EnginePresetSchema).min(1),
  prompts: z.array(PromptTemplateSchema).min(1),
  glossary: z.array(GlossaryEntrySchema),
  display: DisplaySettingsSchema,
  reader: ReaderSettingsSchema.default({
    theme: 'auto',
    fontSize: 'md',
    width: 'medium',
  }),
  interactions: InteractionSettingsSchema,
  domainRules: DomainRulesSchema,
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export const BUILTIN_PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'prompt-tech-natural',
    name: '自然技术向（默认）',
    description: '适合技术文档、博客、GitHub、Hacker News，兼顾准确性与中文可读性',
    systemPrompt:
      'You are an expert technical translator. Translate into natural, idiomatic {{targetLang}} while preserving technical accuracy and tone. Never alter placeholders like {{0}} or inline markers like [[0]]...[[/0]]. Keep code identifiers, CLI flags, API names, and product names intact.',
    userPromptTemplate:
      'Page Context: {{pageTitle}}\n{{glossarySection}}\nTranslate each item in the JSON array accurately. Return ONLY a JSON object with shape {"translations":[{"id":0,"text":"..."}]}.',
    builtin: true,
  },
  {
    id: 'prompt-academic',
    name: '精准学术向',
    description: '适合 arXiv 论文、Wikipedia、严肃报告，措辞严谨规范',
    systemPrompt:
      'You are an academic translator specializing in computer science, science, and engineering papers. Translate into formal, precise {{targetLang}}. Preserve every placeholder {{n}} and marker [[n]]...[[/n]] exactly.',
    userPromptTemplate:
      'Document: {{pageTitle}}\n{{glossarySection}}\nTranslate all items faithfully into formal {{targetLang}}. Output strictly {"translations":[{"id":0,"text":"..."}]}.',
    builtin: true,
  },
  {
    id: 'prompt-concise',
    name: '极简直译',
    description: '尽量贴近原句结构，减少润色与意译，适合快速对照阅读',
    systemPrompt:
      'You are a literal, concise translator. Translate directly into {{targetLang}} preserving original structure and placeholders ({{n}}, [[n]]...[[/n]]).',
    userPromptTemplate:
      'Context: {{pageTitle}}\n{{glossarySection}}\nReturn strict JSON {"translations":[{"id":0,"text":"..."}]}.',
    builtin: true,
  },
  {
    id: 'prompt-social',
    name: '社媒口语向',
    description: '适合 X/Twitter、Reddit、评论区与视频字幕，自然流畅不生硬',
    systemPrompt:
      'You are a bilingual translator fluent in internet culture, tech communities, and spoken conversation. Translate into natural, conversational {{targetLang}} without losing meaning. Keep placeholders {{n}} and markers [[n]]...[[/n]] intact.',
    userPromptTemplate:
      'Context: {{pageTitle}}\n{{glossarySection}}\nTranslate naturally as spoken/social {{targetLang}}. Output strictly {"translations":[{"id":0,"text":"..."}]}.',
    builtin: true,
  },
];

export const ENGINE_TEMPLATES: Omit<EnginePreset, 'id'>[] = [
  {
    name: 'Google 免费翻译（免配置）',
    type: 'google-free',
    apiKey: '',
    baseUrl: 'https://translate.googleapis.com',
    model: 'gtx',
    temperature: 0,
    maxTokens: 2048,
    maxConcurrency: 4,
    maxBatchChars: 1200,
    maxBatchItems: 6,
  },
  {
    name: '微软 Edge 免费翻译（免配置）',
    type: 'microsoft-free',
    apiKey: '',
    baseUrl: 'https://edge.microsoft.com',
    model: 'edge-free',
    temperature: 0,
    maxTokens: 2048,
    maxConcurrency: 4,
    maxBatchChars: 1500,
    maxBatchItems: 8,
  },
  {
    name: 'DeepSeek (V3 / Chat)',
    type: 'openai-compatible',
    apiKey: '',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    temperature: 0.2,
    maxTokens: 4096,
    maxConcurrency: 3,
    maxBatchChars: 1600,
    maxBatchItems: 8,
  },
  {
    name: 'OpenAI (GPT-4o mini)',
    type: 'openai-compatible',
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    temperature: 0.2,
    maxTokens: 4096,
    maxConcurrency: 4,
    maxBatchChars: 1800,
    maxBatchItems: 8,
  },
  {
    name: '阿里云百炼 (Qwen-Plus)',
    type: 'openai-compatible',
    apiKey: '',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    temperature: 0.2,
    maxTokens: 4096,
    maxConcurrency: 3,
    maxBatchChars: 1600,
    maxBatchItems: 8,
  },
  {
    name: 'OpenRouter',
    type: 'openai-compatible',
    apiKey: '',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
    temperature: 0.2,
    maxTokens: 4096,
    maxConcurrency: 3,
    maxBatchChars: 1600,
    maxBatchItems: 8,
  },
  {
    name: 'Anthropic Claude',
    type: 'claude',
    apiKey: '',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-3-5-haiku-latest',
    temperature: 0.2,
    maxTokens: 4096,
    maxConcurrency: 3,
    maxBatchChars: 1800,
    maxBatchItems: 8,
  },
  {
    name: 'Google Gemini',
    type: 'gemini',
    apiKey: '',
    baseUrl: 'https://generativelanguage.googleapis.com',
    model: 'gemini-2.5-flash',
    temperature: 0.2,
    maxTokens: 4096,
    maxConcurrency: 4,
    maxBatchChars: 2000,
    maxBatchItems: 10,
  },
  {
    name: '本地 Ollama',
    type: 'openai-compatible',
    apiKey: '',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    temperature: 0.2,
    maxTokens: 4096,
    maxConcurrency: 2,
    maxBatchChars: 1000,
    maxBatchItems: 5,
  },
];

export const DEFAULT_PRESETS: EnginePreset[] = [
  {
    id: 'preset-google-free',
    ...ENGINE_TEMPLATES[0],
  },
  {
    id: 'preset-microsoft-free',
    ...ENGINE_TEMPLATES[1],
  },
];

export const DEFAULT_CONFIG: AppConfig = {
  version: 1,
  targetLang: 'zh-CN',
  sourceLang: 'auto',
  activePresetId: 'preset-google-free',
  activePromptId: 'prompt-tech-natural',
  presets: DEFAULT_PRESETS,
  prompts: BUILTIN_PROMPT_TEMPLATES,
  glossary: [],
  display: {
    mode: 'bilingual',
    scope: 'smart',
    style: 'dimmed',
    colorPreset: 'ocean-blue',
    customTextColor: '#1d5fa7',
    fontFamily: 'sans',
    accentColor: '#1d5fa7',
    fontScale: 0.96,
  },
  reader: {
    theme: 'auto',
    fontSize: 'md',
    width: 'medium',
  },
  interactions: {
    selectionPopup: {
      enabled: true,
      showMiniIcon: true,
    },
    inputTranslate: {
      enabled: true,
      targetLang: 'en',
      triggerCount: 3,
    },
    youtubeSubtitles: {
      enabled: true,
      autoEnable: false,
      displayMode: 'bilingual',
      order: 'source-first',
      fontSize: 18,
    },
  },
  domainRules: {
    autoTranslateDomains: [],
    neverTranslateDomains: ['localhost', '127.0.0.1'],
    customSiteRules: [],
  },
};

export const TARGET_LANGUAGES = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
] as const;
