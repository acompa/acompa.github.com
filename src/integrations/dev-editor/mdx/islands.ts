

interface Island {
  /** What the component rendered, with `<mdx-slot>` where its content goes. */
  template: HTMLElement;
  index: number;
  name: string;
}

const PAGE = '/__editor/islands';

/** The components of one post, rendered by Astro and looked up by the source of their tag. */
export class Islands {
  readonly #slug: string;
  readonly #byKey = new Map<string, Island>();
  readonly #scripted = new Set<string>();

  private constructor(slug: string) {
    this.#slug = slug;
  }

  static async load(slug: string): Promise<Islands> {
    const islands = new Islands(slug);
    const get = () => fetch(`${PAGE}/${encodeURIComponent(slug)}/`, { cache: 'no-store' });
    let res = await get();
    // Astro needs a moment to notice a post that was just created or renamed.
    for (let i = 0; i < 5 && res.status === 404; i++) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      res = await get();
    }
    if (!res.ok) throw new Error(`Components could not be rendered (${res.status})`);
    islands.#read(new DOMParser().parseFromString(await res.text(), 'text/html'));
    return islands;
  }

  #read(page: Document) {
    document.head.querySelectorAll('style[data-island-style]').forEach((el) => el.remove());
    document.head.append(...page.querySelectorAll('style[data-island-style]'));

    page.querySelectorAll<HTMLElement>('mdx-island').forEach((template, index) => {
      const name = template.dataset.name ?? '';
      const scripts = template.querySelectorAll('script');
      if (scripts.length > 0) this.#scripted.add(name);
      scripts.forEach((el) => el.remove());
      for (const el of template.querySelectorAll('*')) {
        el.removeAttribute('data-astro-source-file');
        el.removeAttribute('data-astro-source-loc');
      }
      this.#byKey.set(template.dataset.key ?? '', { template, index, name });
    });
  }

  /** A fresh copy of what the component rendered. */
  render(key: string): DocumentFragment | null {
    const island = this.#byKey.get(key);
    if (!island) return null;
    const copy = document.createDocumentFragment();
    copy.append(...(document.importNode(island.template, true) as HTMLElement).childNodes);
    return copy;
  }

  /** The outer tag of an element with nothing in it. */
  shell(key: string): HTMLElement | null {
    const el = this.#byKey.get(key)?.template.firstElementChild;
    return el ? (document.importNode(el, false) as HTMLElement) : null;
  }

  /** A component with a client script gets a page of its own, where that script runs as it does in the post. */
  frameUrl(key: string): string | null {
    const island = this.#byKey.get(key);
    if (!island || !this.#scripted.has(island.name)) return null;
    return `${PAGE}/${encodeURIComponent(this.#slug)}/?only=${island.index}`;
  }
}
