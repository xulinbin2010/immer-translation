export interface ViewportObserverOptions {
  scrollRoot?: Element | null;
  observeRoot?: Node | null;
  watchMutations?: boolean;
}

export class ViewportAndDomObserver {
  private intersectionObserver: IntersectionObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private elementCallbacks = new WeakMap<Element, () => void>();
  private mutationTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private onDomMutated: () => void,
    private options: ViewportObserverOptions = {}
  ) {}

  start(): void {
    this.intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const cb = this.elementCallbacks.get(entry.target);
          if (cb) {
            this.elementCallbacks.delete(entry.target);
            this.intersectionObserver?.unobserve(entry.target);
            cb();
          }
        }
      },
      {
        root: this.options.scrollRoot ?? null,
        rootMargin: '400px 0px',
        threshold: 0.01,
      }
    );

    if (this.options.watchMutations !== false) {
      this.mutationObserver = new MutationObserver((mutations) => {
        // Ignore mutations caused solely by ImmerTranslate injected elements
        const hasExternalAdd = mutations.some((m) =>
          Array.from(m.addedNodes).some(
            (node) =>
              node instanceof Element &&
              !node.hasAttribute('data-it-wrapper') &&
              !node.hasAttribute('data-it-orig') &&
              !node.closest('[data-it-ui]') &&
              node.tagName.toLowerCase() !== 'immer-translate-reader'
          )
        );
        if (!hasExternalAdd) return;

        if (this.mutationTimer) clearTimeout(this.mutationTimer);
        this.mutationTimer = setTimeout(() => {
          this.mutationTimer = null;
          this.onDomMutated();
        }, 300);
      });

      const target = this.options.observeRoot ?? document.body;
      if (target) {
        this.mutationObserver.observe(target, {
          childList: true,
          subtree: true,
        });
      }
    }
  }

  observeElement(el: Element, onVisible: () => void): void {
    if (!this.intersectionObserver) return;
    this.elementCallbacks.set(el, onVisible);
    this.intersectionObserver.observe(el);
  }

  dispose(): void {
    if (this.mutationTimer) {
      clearTimeout(this.mutationTimer);
      this.mutationTimer = null;
    }
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
  }
}
