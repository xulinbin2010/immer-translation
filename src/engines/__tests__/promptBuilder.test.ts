import { describe, expect, it } from 'vitest';
import { BUILTIN_PROMPT_TEMPLATES, type GlossaryEntry } from '../../types/config';
import { buildBatchMessages, filterMatchingGlossary } from '../promptBuilder';

describe('promptBuilder', () => {
  const glossary: GlossaryEntry[] = [
    { id: '1', source: 'Hydration', target: '水合', caseSensitive: false, enabled: true },
    { id: '2', source: 'Serverless', target: '无服务器', caseSensitive: true, enabled: true },
    { id: '3', source: 'DisabledTerm', target: '禁用', caseSensitive: false, enabled: false },
  ];

  it('filters glossary entries to only terms appearing in the current batch', () => {
    const matched = filterMatchingGlossary(
      ['React hydration improves startup performance.'],
      glossary
    );
    expect(matched).toHaveLength(1);
    expect(matched[0].source).toBe('Hydration');

    // Case-sensitive term should not match lowercase
    const missCase = filterMatchingGlossary(['serverless functions'], glossary);
    expect(missCase).toHaveLength(0);
  });

  it('injects page title, matched glossary, and strict JSON instruction', () => {
    const matched = filterMatchingGlossary(['React Hydration guide'], glossary);
    const built = buildBatchMessages(
      [{ id: 10, text: 'React Hydration guide' }],
      { title: 'React Docs', url: 'https://react.dev' },
      'zh-CN',
      BUILTIN_PROMPT_TEMPLATES[0],
      matched
    );

    expect(built.system).toContain('Simplified Chinese');
    expect(built.system).toContain('{{0}}');
    expect(built.user).toContain('Page Context: React Docs');
    expect(built.user).toContain('"Hydration" => "水合"');
    expect(built.user).toContain('"id":10');
  });
});
