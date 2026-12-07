import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PROMPT_TEMPLATES, type EnginePreset } from '../../types/config';
import { ClaudeEngine } from '../claude';
import { GeminiEngine } from '../gemini';
import { GoogleFreeEngine } from '../googleFree';
import { clearMicrosoftAuthCacheForTest, MicrosoftFreeEngine } from '../microsoftFree';
import { OpenAICompatibleEngine } from '../openai';

const baseReq = {
  items: [
    { id: 1, text: 'Hello {{0}}' },
    { id: 2, text: 'World' },
  ],
  pageContext: { title: 'Test Page', url: 'https://example.com' },
  targetLang: 'zh-CN',
  sourceLang: 'auto',
  template: BUILTIN_PROMPT_TEMPLATES[0],
  matchedGlossary: [],
};

describe('Translation engine adapters', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearMicrosoftAuthCacheForTest();
  });

  it('OpenAICompatibleEngine sends bearer auth, strips markdown fences, and falls back on 400 response_format', async () => {
    const preset: EnginePreset = {
      id: 'oa',
      name: 'OpenAI',
      type: 'openai-compatible',
      apiKey: 'sk-test',
      baseUrl: 'https://api.example.com/v1/',
      model: 'gpt-4o-mini',
      temperature: 0.2,
      maxTokens: 1024,
      maxConcurrency: 2,
      maxBatchChars: 1200,
      maxBatchItems: 6,
    };

    const fetchMock = vi
      .fn()
      // First call rejects response_format with 400
      .mockResolvedValueOnce(new Response('response_format unsupported', { status: 400 }))
      // Retry without response_format succeeds with markdown fenced JSON
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '```json\n{"translations":[{"id":1,"text":"你好 {{0}}"},{"id":2,"text":"世界"}]}\n```',
                },
              },
            ],
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const engine = new OpenAICompatibleEngine(preset);
    const results = await engine.translateBatch(baseReq);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.com/v1/chat/completions');
    expect(results).toEqual([
      { id: 1, text: '你好 {{0}}' },
      { id: 2, text: '世界' },
    ]);
  });

  it('OpenAICompatibleEngine falls back per missing item when batch drops an ID', async () => {
    const preset: EnginePreset = {
      id: 'oa2',
      name: 'OpenAI',
      type: 'openai-compatible',
      apiKey: 'sk-test',
      baseUrl: 'https://api.example.com/v1',
      model: 'gpt-4o-mini',
      temperature: 0.2,
      maxTokens: 1024,
      maxConcurrency: 2,
      maxBatchChars: 1200,
      maxBatchItems: 6,
    };

    const fetchMock = vi
      .fn()
      // Batch returns only id 1, omitting id 2
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"translations":[{"id":1,"text":"你好 {{0}}"}]}' } }],
          }),
          { status: 200 }
        )
      )
      // Single-item fallback for id 2
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '世界' } }],
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const engine = new OpenAICompatibleEngine(preset);
    const results = await engine.translateBatch(baseReq);
    expect(results).toEqual([
      { id: 1, text: '你好 {{0}}' },
      { id: 2, text: '世界' },
    ]);
  });

  it('ClaudeEngine uses x-api-key and anthropic headers', async () => {
    const preset: EnginePreset = {
      id: 'cl',
      name: 'Claude',
      type: 'claude',
      apiKey: 'sk-ant-test',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-3-5-haiku-latest',
      temperature: 0.2,
      maxTokens: 1024,
      maxConcurrency: 2,
      maxBatchChars: 1200,
      maxBatchItems: 6,
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          content: [
            {
              type: 'text',
              text: '{"translations":[{"id":1,"text":"你好 {{0}}"},{"id":2,"text":"世界"}]}',
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const engine = new ClaudeEngine(preset);
    const results = await engine.translateBatch(baseReq);

    expect(fetchMock.mock.calls[0][0]).toBe('https://api.anthropic.com/v1/messages');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('sk-ant-test');
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(results).toHaveLength(2);
  });

  it('GeminiEngine passes x-goog-api-key in header (not URL) and parses candidate JSON', async () => {
    const preset: EnginePreset = {
      id: 'gm',
      name: 'Gemini',
      type: 'gemini',
      apiKey: 'gm-secret',
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'gemini-2.5-flash',
      temperature: 0.2,
      maxTokens: 1024,
      maxConcurrency: 2,
      maxBatchChars: 1200,
      maxBatchItems: 6,
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '{"translations":[{"id":1,"text":"你好 {{0}}"},{"id":2,"text":"世界"}]}',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const engine = new GeminiEngine(preset);
    const results = await engine.translateBatch(baseReq);

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
    );
    expect(url).not.toContain('gm-secret');
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({
      'x-goog-api-key': 'gm-secret',
    });
    expect(results[0].text).toBe('你好 {{0}}');
  });

  it('GoogleFreeEngine preserves placeholders across gtx response', async () => {
    const preset: EnginePreset = {
      id: 'gf',
      name: 'Google Free',
      type: 'google-free',
      apiKey: '',
      baseUrl: 'https://translate.googleapis.com',
      model: 'gtx',
      temperature: 0,
      maxTokens: 1024,
      maxConcurrency: 2,
      maxBatchChars: 1200,
      maxBatchItems: 6,
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([[['你好 __ITTOK_0__', 'Hello __ITTOK_0__']]]), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([[['世界', 'World']]]), { status: 200 })
      );
    vi.stubGlobal('fetch', fetchMock);

    const engine = new GoogleFreeEngine(preset);
    const results = await engine.translateBatch(baseReq);
    expect(results).toEqual([
      { id: 1, text: '你好 {{0}}' },
      { id: 2, text: '世界' },
    ]);
  });

  it('MicrosoftFreeEngine calls direct edge translatetext endpoint and preserves placeholders', async () => {
    const preset: EnginePreset = {
      id: 'ms',
      name: 'Microsoft Free',
      type: 'microsoft-free',
      apiKey: '',
      baseUrl: 'https://api-edge.cognitive.microsofttranslator.com',
      model: 'edge-free',
      temperature: 0,
      maxTokens: 1024,
      maxConcurrency: 2,
      maxBatchChars: 1200,
      maxBatchItems: 6,
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { translations: [{ text: '你好 __ITTOK_0__' }] },
          { translations: [{ text: '世界' }] },
        ]),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const engine = new MicrosoftFreeEngine(preset);
    const results = await engine.translateBatch(baseReq);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'https://edge.microsoft.com/translate/translatetext?from=&to=zh-Hans&isEnterpriseClient=false'
    );
    expect((fetchMock.mock.calls[0][1] as RequestInit).body).toBe(
      JSON.stringify(['Hello __ITTOK_0__', 'World'])
    );
    expect(results).toEqual([
      { id: 1, text: '你好 {{0}}' },
      { id: 2, text: '世界' },
    ]);
  });

  it('MicrosoftFreeEngine.translateInput preserves multi-line paragraph breaks', async () => {
    const preset: EnginePreset = {
      id: 'ms',
      name: 'Microsoft Free',
      type: 'microsoft-free',
      apiKey: '',
      baseUrl: 'https://edge.microsoft.com',
      model: 'edge-free',
      temperature: 0,
      maxTokens: 1024,
      maxConcurrency: 2,
      maxBatchChars: 1200,
      maxBatchItems: 6,
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { translations: [{ text: '第一段。' }] },
          { translations: [{ text: '第二段。' }] },
        ]),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const engine = new MicrosoftFreeEngine(preset);
    const out = await engine.translateInput({
      text: 'First paragraph.\n\nSecond paragraph.',
      targetLang: 'zh-CN',
    });
    expect(out).toBe('第一段。\n\n第二段。');
  });
});
