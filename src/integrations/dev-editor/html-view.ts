import { htmlSchema } from '@milkdown/kit/preset/commonmark';
import type { NodeViewConstructor } from '@milkdown/kit/prose/view';
import { $view } from '@milkdown/kit/utils';

/** Raw HTML in a `.md` post. A complete element, such as a video embed, is shown as it is in the post. */
const view: NodeViewConstructor = (node) => {
  const dom = document.createElement('span');
  dom.contentEditable = 'false';
  const value = node.attrs.value as string;
  const page = new DOMParser().parseFromString(value, 'text/html');
  const complete = /<\/[\w-]+>\s*$/.test(value) || /^<(?:img|br|hr)\b[^>]*>$/i.test(value.trim());
  if (complete && page.body.childElementCount > 0) {
    page.querySelectorAll('script').forEach((el) => el.remove());
    dom.append(...page.body.childNodes);
  } else {
    dom.className = 'mdx-chip';
    dom.textContent = value;
  }
  return { dom, ignoreMutation: () => true };
};

export const htmlView = $view(htmlSchema.node, () => view);
