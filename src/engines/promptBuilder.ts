import type { GlossaryEntry, PromptTemplate } from '../types/config';
import type { BatchTranslationItem, PageContext } from '../types/translation';

const LANG_LABEL_MAP: Record<string, string> = {
  'zh-CN': 'Simplified Chinese (简体中文)',
  'zh-TW': 'Traditional Chinese (繁體中文)',
  en: 'English',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
};

export function formatLanguageName(code: string): string {
  return LANG_LABEL_MAP[code] || code;
}

export function filterMatchingGlossary(
  texts: string[],
  glossary: GlossaryEntry[]
): GlossaryEntry[] {
  if (!glossary.length || !texts.length) return [];
  const joined = texts.join('\n');
  const joinedLower = joined.toLowerCase();

  return glossary.filter((entry) => {
    if (!entry.enabled || !entry.source.trim()) return false;
    if (entry.caseSensitive) {
      return joined.includes(entry.source);
    }
    return joinedLower.includes(entry.source.toLowerCase());
  });
}

export function buildGlossarySection(entries: GlossaryEntry[]): string {
  if (entries.length === 0) return '';
  const lines = entries.map((e) => `- "${e.source}" => "${e.target}"`);
  return `Terminology glossary (must follow strictly):\n${lines.join('\n')}`;
}

export interface BuiltMessages {
  system: string;
  user: string;
}

export function buildBatchMessages(
  items: BatchTranslationItem[],
  pageContext: PageContext,
  targetLang: string,
  template: PromptTemplate,
  matchedGlossary: GlossaryEntry[]
): BuiltMessages {
  const langName = formatLanguageName(targetLang);
  const glossarySection = buildGlossarySection(matchedGlossary);
  const pageTitle = pageContext.title?.trim() || pageContext.url || 'Webpage';

  const replaceVars = (str: string) =>
    str
      .replaceAll('{{targetLang}}', langName)
      .replaceAll('{{pageTitle}}', pageTitle)
      .replaceAll('{{glossarySection}}', glossarySection);

  const system = replaceVars(template.systemPrompt).trim();
  const userHeader = replaceVars(template.userPromptTemplate).trim();

  const payloadJson = JSON.stringify(
    items.map((item) => ({ id: item.id, text: item.text }))
  );

  const user = `${userHeader}\n\nInput items:\n${payloadJson}`;
  return { system, user };
}

export function buildExplainMessages(
  text: string,
  contextSentence: string,
  targetLang: string
): BuiltMessages {
  const langName = formatLanguageName(targetLang);
  const system = `You are a bilingual language and technical tutor. Explain selected words, phrases, or sentences in ${langName}. Return ONLY a valid JSON object.`;
  const user = `Selected text: ${JSON.stringify(text)}
Surrounding context sentence: ${JSON.stringify(contextSentence || text)}
Target explanation language: ${langName}

Return ONLY a JSON object with this exact shape:
{
  "translation": "direct concise translation",
  "phonetic": "optional IPA or pronunciation if single word/short phrase, else empty string",
  "partOfSpeech": "optional part of speech or 'technical term', else empty string",
  "briefExplanation": "clear explanation of the meaning in ${langName}",
  "contextUsage": "how it functions specifically inside the surrounding sentence",
  "examples": ["1-2 short bilingual example sentences if helpful"]
}`;
  return { system, user };
}

export function buildInputMessages(text: string, targetLang: string): BuiltMessages {
  const langName = formatLanguageName(targetLang);
  return {
    system: `You are a precise translator. Translate directly into natural, idiomatic ${langName}. Strictly preserve the original line breaks, paragraph spacing, and list formatting. Return ONLY the translated text without quotes, explanations, or extra wrappers.`,
    user: text,
  };
}
