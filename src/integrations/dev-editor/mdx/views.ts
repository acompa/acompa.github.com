import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { NodeView, NodeViewConstructor, ViewMutationRecord } from '@milkdown/kit/prose/view';
import { $view } from '@milkdown/kit/utils';
import type { Islands } from './islands';
import { mdxAtomSchema, mdxElementSchema, mdxInlineAtomSchema, mdxTextElementSchema } from './schema';

const tagName = (open: string) => /^<\s*([\w.:-]*)/.exec(open)?.[1] || 'Fragment';

/** Everything around the content is rendered by the component, so it cannot be typed into. */
function lockAround(contentDOM: HTMLElement, root: HTMLElement) {
  for (let el = contentDOM; el !== root; el = el.parentElement!) {
    for (const sibling of el.parentElement!.children) {
      if (sibling !== el) (sibling as HTMLElement).contentEditable = 'false';
    }
  }
}

function fallbackElement(open: string) {
  const dom = document.createElement('div');
  dom.className = 'mdx-fallback';
  const label = document.createElement('span');
  label.className = 'mdx-label';
  label.contentEditable = 'false';
  label.textContent = tagName(open);
  const contentDOM = document.createElement('div');
  dom.append(label, contentDOM);
  return { dom, contentDOM };
}

/** Renders an opening tag with `<mdx-slot>` where the content goes. */
export type Renderer = Pick<Islands, 'render'>;

/** Put the component around its content, with the content where the component has its slot. */
function renderElement(islands: Renderer, open: string) {
  const rendered = islands.render(open);
  const slot = rendered?.querySelector('mdx-slot');
  if (!rendered || !slot) return fallbackElement(open);

  let dom: HTMLElement;
  if (rendered.childElementCount === 1 && rendered.firstElementChild !== slot) {
    dom = rendered.firstElementChild as HTMLElement;
  } else {
    dom = document.createElement('div');
    dom.append(rendered);
  }

  // The slot of a component is usually alone in its parent. Using that parent keeps
  // selectors such as `.body > :first-child` working.
  const parent = slot.parentElement!;
  const alone = [...parent.childNodes].every((node) => node === slot || !node.textContent?.trim());
  let contentDOM = slot as HTMLElement;
  if (alone && parent.childElementCount === 1) {
    parent.replaceChildren();
    contentDOM = parent;
  }
  lockAround(contentDOM, dom);
  contentDOM.dataset.mdxContent = '';
  return { dom, contentDOM };
}

class ElementView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  #node: ProseNode;

  constructor(node: ProseNode, islands: Renderer) {
    this.#node = node;
    const { dom, contentDOM } = renderElement(islands, node.attrs.open);
    this.dom = dom;
    this.contentDOM = contentDOM;
    dom.dataset.mdx = tagName(node.attrs.open);
  }

  update(node: ProseNode) {
    if (node.type !== this.#node.type || node.attrs.open !== this.#node.attrs.open) return false;
    this.#node = node;
    return true;
  }

  stopEvent(event: Event) {
    const target = event.target as Node;
    return event.type !== 'dragstart' && this.dom.contains(target) && !this.contentDOM.contains(target);
  }

  ignoreMutation(mutation: ViewMutationRecord) {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}

class AtomView implements NodeView {
  readonly dom: HTMLElement;
  #resize: ResizeObserver | null = null;

  constructor(node: ProseNode, islands: Islands) {
    const { kind, value } = node.attrs as { kind: string; value: string };
    const frameUrl = kind === 'jsx' ? islands.frameUrl(value) : null;
    const rendered = kind === 'jsx' && !frameUrl ? islands.render(value) : null;

    if (frameUrl) {
      this.dom = document.createElement('div');
      this.dom.className = 'mdx-frame';
      this.dom.append(this.#frame(frameUrl, value));
    } else if (rendered?.childElementCount === 1) {
      this.dom = rendered.firstElementChild as HTMLElement;
    } else if (rendered?.childNodes.length) {
      this.dom = document.createElement(node.isInline ? 'span' : 'div');
      this.dom.append(rendered);
    } else {
      this.dom = document.createElement(node.isInline ? 'span' : 'div');
      this.dom.className = 'mdx-chip';
      this.dom.textContent = value;
    }
    this.dom.contentEditable = 'false';
    this.dom.title ||= kind === 'jsx' ? tagName(value) : value;
    this.dom.dataset.mdx = kind === 'jsx' ? tagName(value) : kind;
  }

  #frame(url: string, value: string) {
    const frame = document.createElement('iframe');
    frame.src = url;
    frame.title = tagName(value);
    frame.addEventListener('load', () => {
      const body = frame.contentDocument?.body;
      if (!body) return;
      // Margins do not collapse through a frame, so they move to the frame itself.
      const component = body.querySelector<HTMLElement>('mdx-island > :not(script, style)');
      if (component) {
        const { marginTop, marginBottom } = getComputedStyle(component);
        Object.assign(this.dom.style, { marginTop, marginBottom });
        Object.assign(component.style, { marginTop: '0', marginBottom: '0' });
      }
      const fit = () => {
        frame.style.height = `${Math.ceil(body.getBoundingClientRect().height)}px`;
      };
      this.#resize?.disconnect();
      this.#resize = new ResizeObserver(fit);
      this.#resize.observe(body);
      fit();
    });
    return frame;
  }

  ignoreMutation() {
    return true;
  }

  destroy() {
    this.#resize?.disconnect();
  }
}

export const elementView = (renderer: Renderer): NodeViewConstructor => (node) => new ElementView(node, renderer);

export function mdxViews(islands: Islands) {
  const element = elementView(islands);
  const atom: NodeViewConstructor = (node) => new AtomView(node, islands);
  return [
    $view(mdxElementSchema.node, () => element),
    $view(mdxTextElementSchema.node, () => element),
    $view(mdxAtomSchema.node, () => atom),
    $view(mdxInlineAtomSchema.node, () => atom),
  ];
}
