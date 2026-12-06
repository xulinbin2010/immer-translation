import { describe, expect, it } from 'vitest';
import { deserializeToFragment, serializeElement } from '../inlineSerializer';

describe('inlineSerializer', () => {
  it('preserves code blocks as atomic {{n}} and links as [[n]]...[[/n]]', () => {
    const p = document.createElement('p');
    p.innerHTML =
      'Call <code>useEffect()</code> inside <a href="https://react.dev" target="_blank">React Docs</a> for <strong>side effects</strong>.';

    const serialized = serializeElement(p);
    expect(serialized.text).toBe(
      'Call {{0}} inside [[0]]React Docs[[/0]] for [[1]]side effects[[/1]].'
    );
    expect(serialized.atomicNodes).toHaveLength(1);
    expect(serialized.inlineTemplates).toHaveLength(2);

    const frag = deserializeToFragment(
      '在 [[0]]React 文档[[/0]] 中调用 {{0}} 来处理[[1]]副作用[[/1]]。',
      serialized
    );
    const container = document.createElement('div');
    container.appendChild(frag);

    expect(container.querySelector('code')?.textContent).toBe('useEffect()');
    const anchor = container.querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://react.dev');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor?.textContent).toBe('React 文档');
    expect(container.querySelector('strong')?.textContent).toBe('副作用');
  });

  it('neutralizes XSS payloads returned by untrusted model responses', () => {
    const p = document.createElement('p');
    p.textContent = 'Hello world';
    const serialized = serializeElement(p);

    const malicious =
      '<script>window.__xss=1</script><img src=x onerror="alert(1)">你好';
    const frag = deserializeToFragment(malicious, serialized);
    const container = document.createElement('div');
    container.appendChild(frag);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe(malicious);
  });

  it('strips javascript: hrefs from original links', () => {
    const p = document.createElement('p');
    p.innerHTML = '<a href="javascript:alert(1)">Click</a>';
    const serialized = serializeElement(p);
    const frag = deserializeToFragment('[[0]]点击[[/0]]', serialized);
    const container = document.createElement('div');
    container.appendChild(frag);

    const anchor = container.querySelector('a');
    expect(anchor).not.toBeNull();
    expect(anchor?.getAttribute('href')).toBeNull();
  });

  it('appends dropped atomic <code> elements safely when model omits placeholder', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Run <code>pnpm test</code> now.';
    const serialized = serializeElement(p);

    const frag = deserializeToFragment('立即运行测试。', serialized);
    const container = document.createElement('div');
    container.appendChild(frag);

    expect(container.textContent).toContain('立即运行测试。');
    expect(container.querySelector('code')?.textContent).toBe('pnpm test');
  });
});
