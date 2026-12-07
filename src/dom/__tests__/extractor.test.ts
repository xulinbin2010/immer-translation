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
});
