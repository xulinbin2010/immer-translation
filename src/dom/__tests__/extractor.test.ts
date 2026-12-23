import { describe, expect, it } from 'vitest';
import { extractTranslatableBlocks } from '../extractor';

describe('extractTranslatableBlocks', () => {
  it('smart mode extracts main paragraphs and leaf div cards while skipping nav and aside', () => {
    document.body.innerHTML = `
      <header>
        <nav><a href="/docs">Documentation Menu</a></nav>
      </header>
      <main>
        <p>Main article paragraph in English.</p>
        <div class="card">Card summary written directly in a div container.</div>
        <pre><code>const x = 1;</code></pre>
      </main>
      <aside>
        <div class="sidebar-card">Sidebar widget description text here.</div>
      </aside>
    `;

    const blocks = extractTranslatableBlocks(document, 'zh-CN', [], 'smart');
    const texts = blocks.map((b) => b.serialized.text);

    expect(texts).toContain('Main article paragraph in English.');
    expect(texts).toContain('Card summary written directly in a div container.');
    expect(texts).not.toContain('Documentation Menu');
    expect(texts).not.toContain('Sidebar widget description text here.');
    expect(texts).not.toContain('const x = 1;');
  });

  it('full mode extracts nav menus, aside cards, buttons and main content while protecting code and avoiding duplicates', () => {
    document.body.innerHTML = `
      <header>
        <nav>
          <ul>
            <li><a href="/features">Features Overview</a></li>
          </ul>
          <a href="/pricing">Pricing Plans</a>
        </nav>
      </header>
      <main>
        <p>Main body sentence with <a href="/link">inline link</a>.</p>
        <button>Create New Project</button>
        <code>npm install immer</code>
      </main>
      <aside>
        <div class="widget-title">Recent Activity Feed</div>
      </aside>
    `;

    const blocks = extractTranslatableBlocks(document, 'zh-CN', [], 'full');
    const texts = blocks.map((b) => b.serialized.text);

    expect(texts).toContain('[[0]]Features Overview[[/0]]');
    expect(texts).toContain('Pricing Plans');
    expect(texts).toContain('Main body sentence with [[0]]inline link[[/0]].');
    expect(texts).toContain('Create New Project');
    expect(texts).toContain('Recent Activity Feed');
    expect(texts).not.toContain('npm install immer');

    // Should not double-extract inline link inside <p> or <li>
    expect(texts.filter((t) => t.includes('inline link'))).toHaveLength(1);
    expect(texts.filter((t) => t.includes('Features Overview'))).toHaveLength(1);

    // Compact nav items should use inlineMode = true to avoid breaking header layout
    const navLiBlock = blocks.find((b) => b.serialized.text.includes('Features Overview'));
    const navLinkBlock = blocks.find((b) => b.serialized.text === 'Pricing Plans');
    expect(navLiBlock?.inlineMode).toBe(true);
    expect(navLinkBlock?.inlineMode).toBe(true);
  });

  it('extracts X Article Draft.js paragraphs and headings without duplicates while skipping code blocks', () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'x.com' },
    });

    try {
      document.body.innerHTML = `
        <header>
          <nav><a href="/home">Home</a></nav>
        </header>
        <main>
          <div data-testid="twitter-article-title">How I Built an AI Freelance Business</div>
          <div data-testid="twitterArticleRichTextView">
            <div class="DraftEditor-root">
              <div class="public-DraftEditor-content">
                <div data-contents="true">
                  <div data-testid="markdown-code-block">
                    <div data-block="true">
                      <div class="public-DraftStyleDefault-block">
                        <span><span data-text="true">Only use results from my notes, never guess one.</span></span>
                      </div>
                    </div>
                  </div>
                  <div class="longform-unstyled" data-block="true">
                    <div class="public-DraftStyleDefault-block">
                      <span><span data-text="true">Being a generic AI freelancer means it's very difficult to stand out.</span></span>
                    </div>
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
                  <ul>
                    <li class="longform-unordered-list-item" data-block="true">
                      <div class="public-DraftStyleDefault-block">
                        <span><span data-text="true">Focus on paid media and video ads in particular.</span></span>
                      </div>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </main>
      `;

      const blocks = extractTranslatableBlocks(document, 'zh-CN', [], 'smart');
      const texts = blocks.map((b) => b.serialized.text);

      expect(texts).toContain('How I Built an AI Freelance Business');
      expect(texts).toContain("Being a generic AI freelancer means it's very difficult to stand out.");
      expect(texts).toContain('4. Digital marketing (over five figures)');
      expect(texts).toContain('This is making content and ads for other businesses.');
      expect(texts).toContain('Focus on paid media and video ads in particular.');

      // Excluded code block and navigation
      expect(texts).not.toContain('Only use results from my notes, never guess one.');
      expect(texts).not.toContain('Home');

      // No duplicate extraction between [data-block="true"] and nested .public-DraftStyleDefault-block
      expect(texts.filter((t) => t.includes('Digital marketing'))).toHaveLength(1);
      expect(texts.filter((t) => t.includes('This is making content'))).toHaveLength(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it('extracts span-wrapped leaf div paragraphs in generic rich-text pages without pulling button containers', () => {
    document.body.innerHTML = `
      <main>
        <div class="rich-paragraph">
          <span><span>Organic is your usual TikTok and Instagram Reels, and paid is typically Meta ads.</span></span>
        </div>
        <div class="toolbar">
          <button><span>Publish Article Now</span></button>
        </div>
      </main>
    `;

    const smartBlocks = extractTranslatableBlocks(document, 'zh-CN', [], 'smart');
    const smartTexts = smartBlocks.map((b) => b.serialized.text);
    expect(smartTexts).toContain(
      'Organic is your usual TikTok and Instagram Reels, and paid is typically Meta ads.'
    );
    expect(smartTexts).not.toContain('Publish Article Now');

    const fullBlocks = extractTranslatableBlocks(document, 'zh-CN', [], 'full');
    const fullParagraph = fullBlocks.find((b) => b.serialized.text.includes('Organic is your usual'));
    expect(fullParagraph).toBeDefined();
    expect(fullParagraph?.element.tagName).toBe('DIV');
    expect(fullParagraph?.inlineMode).toBe(false);
  });
});
