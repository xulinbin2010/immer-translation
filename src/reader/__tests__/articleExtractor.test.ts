import { describe, expect, it } from 'vitest';
import { extractArticleForReader } from '../articleExtractor';

function setMockLocation(url: string): () => void {
  const original = window.location;
  const parsed = new URL(url);
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      ...original,
      href: parsed.href,
      hostname: parsed.hostname,
      pathname: parsed.pathname,
      origin: parsed.origin,
    },
  });
  return () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: original,
    });
  };
}

describe('extractArticleForReader', () => {
  it('extracts standard article via Readability, strips scripts/XSS, and strips injected ImmerTranslate nodes', () => {
    const restoreLoc = setMockLocation('https://blog.example.com/posts/bilingual-reader');
    try {
      document.title = 'Building a Bilingual Reader Mode';
      document.body.innerHTML = `
        <header><nav><a href="/home">Home</a><a href="/about">About</a></nav></header>
        <main>
          <article>
            <h1>Building a Bilingual Reader Mode</h1>
            <p data-it-state="done" class="it-only-translated">
              <span data-it-orig="1">Reading technical articles in a foreign language is much easier when translations sit right below each paragraph.</span>
              <span data-it-wrapper="1" class="it-trans-wrapper it-block">当译文紧跟在每段下方时，阅读外语技术文章会轻松得多。</span>
            </p>
            <p>
              Modern browsers restrict extensions from injecting scripts into privileged reader pages, so embedding an isolated Shadow DOM reader provides complete control over typography, theme, and selection popups.
            </p>
            <p>
              Another huge benefit is image compatibility: staying inside the same page preserves cookies and referrer headers for protected media assets.
              <a href="/docs/guide" onclick="alert(1)">Read the guide</a>
            </p>
            <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-src="/images/diagram.png" alt="Architecture" />
            <script>window.__xss = true;</script>
          </article>
        </main>
        <aside><div>Related links and newsletter promo</div></aside>
      `;

      const article = extractArticleForReader(document);
      expect(article).not.toBeNull();
      expect(article?.title).toContain('Building a Bilingual Reader Mode');
      expect(article?.contentHtml).toContain('Reading technical articles in a foreign language');
      expect(article?.contentHtml).not.toContain('当译文紧跟在每段下方时');
      expect(article?.contentHtml).not.toContain('<script');
      expect(article?.contentHtml).not.toContain('onclick=');
      expect(article?.contentHtml).toContain('https://blog.example.com/images/diagram.png');
      expect(article?.contentHtml).toContain('https://blog.example.com/docs/guide');
      expect(article?.contentHtml).toContain('rel="noopener noreferrer"');
    } finally {
      restoreLoc();
    }
  });

  it('extracts X Article Draft.js structure into clean semantic HTML via SPA adapter', () => {
    const restoreLoc = setMockLocation('https://x.com/author/article/12345');
    try {
      document.title = 'AI Freelance Playbook / X';
      document.body.innerHTML = `
        <main>
          <div data-testid="User-Name">Alex Writer @alex</div>
          <div data-testid="twitter-article-title">How I Built an AI Freelance Business</div>
          <div data-testid="twitterArticleRichTextView">
            <div class="DraftEditor-root">
              <div class="public-DraftEditor-content">
                <div data-contents="true">
                  <div class="longform-unstyled" data-block="true" data-it-state="done">
                    <div class="public-DraftStyleDefault-block">
                      <span><span data-text="true">Being a generic AI freelancer means it is very difficult to stand out.</span></span>
                    </div>
                    <span data-it-wrapper="1">做一个泛泛的 AI 自由职业者很难脱颖而出。</span>
                  </div>
                  <h2 class="longform-header-two" data-block="true">
                    <div class="public-DraftStyleDefault-block">
                      <span><span data-text="true">4. Digital marketing (over five figures)</span></span>
                    </div>
                  </h2>
                  <div class="longform-unstyled" data-block="true">
                    <div class="public-DraftStyleDefault-block">
                      <span><span data-text="true">This is making content and ads for other businesses.</span></span>
                    </div>
                  </div>
                  <div data-testid="markdown-code-block">const prompt = "Never guess results";</div>
                </div>
              </div>
            </div>
          </div>
        </main>
      `;

      const article = extractArticleForReader(document);
      expect(article).not.toBeNull();
      expect(article?.extractorSource).toBe('adapter-x-article');
      expect(article?.title).toBe('How I Built an AI Freelance Business');
      expect(article?.byline).toContain('Alex Writer');

      const container = document.createElement('div');
      container.innerHTML = article?.contentHtml ?? '';
      expect(container.querySelectorAll('p').length).toBeGreaterThanOrEqual(2);
      expect(container.querySelector('h2')?.textContent).toContain('4. Digital marketing');
      expect(container.querySelector('pre code')?.textContent).toContain('const prompt');
      expect(container.textContent).not.toContain('做一个泛泛的 AI 自由职业者很难脱颖而出');
    } finally {
      restoreLoc();
    }
  });

  it('extracts local plain-text Markdown files for Reader Mode without duplicating H1 title', () => {
    const restoreLoc = setMockLocation('file:///Users/alice/docs/design-spec.md');
    try {
      document.title = 'design-spec.md';
      document.body.innerHTML = `<pre style="white-space: pre-wrap;"># Bilingual Design Specification

This local markdown file should open cleanly inside bilingual reader mode with proper headings and code blocks.

## Core Pipeline

1. Detect browser plain-text document wrapper.
2. Convert markdown into semantic HTML paragraphs while preserving inline \`code\` tokens.

\`\`\`ts
const untouched = true;
\`\`\`
</pre>`;

      const article = extractArticleForReader(document);
      expect(article).not.toBeNull();
      expect(article?.extractorSource).toBe('adapter-plain-text');
      expect(article?.title).toBe('Bilingual Design Specification');
      expect(article?.siteName).toBe('本地 Markdown');

      const container = document.createElement('div');
      container.innerHTML = article?.contentHtml ?? '';
      expect(container.querySelector('h1')).toBeNull();
      expect(container.querySelector('h2')?.textContent).toBe('Core Pipeline');
      expect(container.querySelectorAll('ol li')).toHaveLength(2);
      expect(container.querySelector('pre code')?.textContent).toContain('const untouched = true;');
    } finally {
      restoreLoc();
    }
  });

  it('returns null when page has no meaningful article content', () => {
    const restoreLoc = setMockLocation('https://empty.example.com/');
    try {
      document.title = 'Login';
      document.body.innerHTML = `
        <header><nav><a href="/login">Sign in</a></nav></header>
        <form><input type="text" /><button>Login</button></form>
      `;

      const article = extractArticleForReader(document);
      expect(article).toBeNull();
    } finally {
      restoreLoc();
    }
  });
});
