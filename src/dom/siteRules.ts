import type { SiteRule } from '../types/config';
import { matchDomain } from '../utils/domHelpers';

export const BUILTIN_SITE_RULES: SiteRule[] = [
  {
    id: 'builtin-github',
    name: 'GitHub',
    hostnamePattern: 'github.com',
    includeSelectors: [
      '.markdown-body p',
      '.markdown-body li',
      '.markdown-body h1',
      '.markdown-body h2',
      '.markdown-body h3',
      '.markdown-body h4',
      '.markdown-body blockquote',
      '.markdown-body td',
      '.markdown-body th',
      '.comment-body p',
      '.comment-body li',
      '.comment-body blockquote',
      'p.f4',
    ],
    excludeSelectors: ['.blob-code', '.react-code-text', '.highlight', 'pre', 'code'],
    enabled: true,
  },
  {
    id: 'builtin-twitter',
    name: 'X / Twitter',
    hostnamePattern: 'x.com',
    includeSelectors: [
      '[data-testid="tweetText"]',
      '[data-testid="twitter-article-title"]',
      '[data-testid="twitterArticleRichTextView"] p',
      '[data-testid="twitterArticleRichTextView"] h1',
      '[data-testid="twitterArticleRichTextView"] h2',
      '[data-testid="twitterArticleRichTextView"] h3',
      '[data-testid="twitterArticleRichTextView"] li',
      '[data-testid="twitterArticleRichTextView"] blockquote',
      '[data-testid="twitterArticleRichTextView"] [data-block="true"]',
      '[data-testid="twitterArticleRichTextView"] .public-DraftStyleDefault-block',
      '[data-testid="UserDescription"]',
    ],
    excludeSelectors: [
      '[data-testid="User-Name"]',
      'time',
      '[role="group"]',
      '[data-testid="markdown-code-block"]',
    ],
    enabled: true,
  },
  {
    id: 'builtin-twitter-legacy',
    name: 'Twitter Legacy',
    hostnamePattern: 'twitter.com',
    includeSelectors: [
      '[data-testid="tweetText"]',
      '[data-testid="twitter-article-title"]',
      '[data-testid="twitterArticleRichTextView"] p',
      '[data-testid="twitterArticleRichTextView"] h1',
      '[data-testid="twitterArticleRichTextView"] h2',
      '[data-testid="twitterArticleRichTextView"] h3',
      '[data-testid="twitterArticleRichTextView"] li',
      '[data-testid="twitterArticleRichTextView"] blockquote',
      '[data-testid="twitterArticleRichTextView"] [data-block="true"]',
      '[data-testid="twitterArticleRichTextView"] .public-DraftStyleDefault-block',
      '[data-testid="UserDescription"]',
    ],
    excludeSelectors: [
      '[data-testid="User-Name"]',
      'time',
      '[role="group"]',
      '[data-testid="markdown-code-block"]',
    ],
    enabled: true,
  },
  {
    id: 'builtin-reddit',
    name: 'Reddit',
    hostnamePattern: '*.reddit.com',
    includeSelectors: [
      'shreddit-post h1',
      'shreddit-post [slot="text-body"] p',
      'shreddit-comment [slot="comment"] p',
      '[data-testid="post-content"] h1',
      '[data-testid="post-content"] p',
      '[data-testid="comment"] p',
    ],
    excludeSelectors: ['pre', 'code', '[slot="credit-bar"]'],
    enabled: true,
  },
  {
    id: 'builtin-hackernews',
    name: 'Hacker News',
    hostnamePattern: 'news.ycombinator.com',
    includeSelectors: ['.titleline > a', '.commtext', '.commtext p', '.toptext p'],
    excludeSelectors: ['pre', 'code', '.reply'],
    enabled: true,
  },
  {
    id: 'builtin-substack',
    name: 'Substack',
    hostnamePattern: '*.substack.com',
    includeSelectors: [
      'article h1',
      'article h2',
      'article h3',
      'article p',
      'article li',
      'article blockquote',
      'article figcaption',
    ],
    excludeSelectors: ['pre', 'code', '.subscription-widget'],
    enabled: true,
  },
  {
    id: 'builtin-medium',
    name: 'Medium',
    hostnamePattern: 'medium.com',
    includeSelectors: [
      'article h1',
      'article h2',
      'article h3',
      'article p',
      'article li',
      'article blockquote',
      'article figcaption',
    ],
    excludeSelectors: ['pre', 'code'],
    enabled: true,
  },
  {
    id: 'builtin-mdn',
    name: 'MDN Web Docs',
    hostnamePattern: 'developer.mozilla.org',
    includeSelectors: [
      'main article h1',
      'main article h2',
      'main article h3',
      'main article p',
      'main article li',
      'main article td',
      'main article blockquote',
    ],
    excludeSelectors: ['pre', 'code', '.code-example', 'nav'],
    enabled: true,
  },
  {
    id: 'builtin-wikipedia',
    name: 'Wikipedia',
    hostnamePattern: '*.wikipedia.org',
    includeSelectors: [
      '#firstHeading',
      '.mw-parser-output > p',
      '.mw-parser-output > ul > li',
      '.mw-parser-output > ol > li',
      '.mw-parser-output > blockquote',
      '.mw-parser-output > h2',
      '.mw-parser-output > h3',
    ],
    excludeSelectors: ['pre', 'code', '.mw-editsection', '.reference', '.reflist', '.infobox'],
    enabled: true,
  },
  {
    id: 'builtin-arxiv',
    name: 'arXiv / ar5iv',
    hostnamePattern: 'arxiv.org',
    includeSelectors: ['h1.title', 'blockquote.abstract', '.ltx_p', '.ltx_title'],
    excludeSelectors: ['pre', 'code', '.ltx_Math', 'mjx-container', '.MathJax'],
    enabled: true,
  },
];

export function matchSiteRule(hostname: string, customRules: SiteRule[]): SiteRule | null {
  for (const rule of customRules) {
    if (rule.enabled && matchDomain(hostname, rule.hostnamePattern)) {
      return rule;
    }
  }
  for (const rule of BUILTIN_SITE_RULES) {
    if (rule.enabled && matchDomain(hostname, rule.hostnamePattern)) {
      return rule;
    }
  }
  return null;
}
