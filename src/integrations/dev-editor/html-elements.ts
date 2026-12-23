import type { Editor } from '@milkdown/kit/core';
import { blockContainerTypes } from '@milkdown/kit/preset/commonmark';
import { $remark, $view } from '@milkdown/kit/utils';
import type { Html, List, ListItem, Node, Nodes, Parent, Root } from 'mdast';
import type { Parser, Plugin } from 'unified';
import { keepComponents, typeBelowComponent } from './mdx/keep-tags';
import { elementHandlers, writtenIn, type MdxElementNode } from './mdx/remark-mdx-nodes';
import { mdxElementSchema } from './mdx/schema';
import { elementView } from './mdx/views';

/**
 * HTML around Markdown in a `.md` post, such as `<aside class="prompt-excerpt">`. Markdown reads the
 * opening and the closing tags as two blocks of HTML. Here they are one element around the text.
 */

const TAG = /<!--[\s\S]*?-->|<(script|style|textarea|title)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-z][\w-]*)(?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;

/** The tags in `html` that are closed or opened outside of it. */
function openTags(html: string) {
  const closes: string[] = [];
  const opens: string[] = [];
  for (const [, , slash, name] of html.matchAll(TAG)) {
    if (!name || VOID.test(name)) continue;
    const tag = name.toLowerCase();
    if (!slash) opens.push(tag);
    else if (opens.at(-1) === tag) opens.pop();
    else closes.push(tag);
  }
  return { closes, opens };
}

/** An indented closing tag below a list is read as the last thing in its last item. */
function closingInList(list: List) {
  const holders: Parent[] = [];
  let last = list as Nodes;
  while (last.type === 'list' || last.type === 'listItem') {
    holders.push(last);
    const next: Nodes | undefined = last.children.at(-1);
    if (!next) return null;
    last = next;
  }
  if (last.type !== 'html' || holders.at(-1)!.children.length < 2) return null;
  const takeOut = () => {
    holders.at(-1)!.children.pop();
    for (const holder of holders.reverse()) {
      holder.position!.end = holder.children.at(-1)!.position!.end;
      if (holder.type === 'listItem') (holder as ListItem).spread = holder.children.length > 1;
    }
  };
  return { html: last, takeOut };
}

/** Puts what is between an opening and its closing tags in one element. Tags without a match stay as they are. */
function pairTags(parent: Root, source: string) {
  const out: Node[] = [];
  const waiting: { at: number; opens: string[] }[] = [];

  /** Ends the last open element with the tags in `parts`, if they are the ones that it needs. */
  const close = (parts: Html[], takeOut?: () => void) => {
    const opener = waiting.at(-1);
    const tags = openTags(parts.map(({ value }) => value).join('\n'));
    const isMatch = opener && opener.at < out.length - 1 && !tags.opens.length;
    if (!isMatch || opener.opens.toReversed().join() !== tags.closes.join()) return false;

    takeOut?.();
    waiting.pop();
    const [first, ...children] = out.splice(opener.at) as [Html, ...Node[]];
    let from = parts[0]!.position!.start.offset!;
    while (source[from - 1] === ' ') from -= 1;
    const { end } = parts.at(-1)!.position!;
    const position = { start: first.position!.start, end };
    out.push({
      type: 'mdxElement',
      open: first.value,
      close: source.slice(from, end.offset),
      children,
      position,
      ...writtenIn(source, position, children),
    } as MdxElementNode);
    return true;
  };

  const blocks = parent.children;
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    const next = blocks[i + 1];
    const inList = block.type === 'list' && waiting.length ? closingInList(block) : null;
    if (inList) {
      out.push(block);
      const isClosed = close([inList.html], inList.takeOut);
      if (!isClosed && next?.type === 'html' && close([inList.html, next], inList.takeOut)) i += 1;
      continue;
    }
    if (block.type === 'html') {
      const { closes, opens } = openTags(block.value);
      if (closes.length && close([block])) continue;
      if (closes.length) waiting.length = 0;
      else if (opens.length) waiting.push({ at: out.length, opens });
    }
    out.push(block);
  }
  parent.children = out as Root['children'];
}

const remarkHtmlElements: Plugin<[], Root> = function () {
  const data = this.data() as { toMarkdownExtensions?: unknown[] };
  (data.toMarkdownExtensions ??= []).push({ handlers: elementHandlers });
  const parse = this.parser as Parser<Root>;
  this.parser = (source, file) => {
    const tree = parse(source, file) as Root;
    pairTags(tree, source);
    return tree;
  };
};

/** The opening tags with a slot for the text. The browser adds the closing ones. */
function render(open: string) {
  const template = document.createElement('template');
  template.innerHTML = `${open}<mdx-slot></mdx-slot>`;
  template.content.querySelectorAll('script').forEach((el) => el.remove());
  template.content.querySelectorAll('details').forEach((el) => (el.open = true));
  return document.importNode(template.content, true);
}

export function useHtmlElements(editor: Editor, onRefused: () => void) {
  editor
    // Without this, a line of HTML inside an element does not fit there, and the parser drops the whole element.
    .config((ctx) => ctx.update(blockContainerTypes.key, (types) => [...types, 'mdxElement']))
    .use($remark('remarkHtmlElements', () => remarkHtmlElements))
    .use(mdxElementSchema)
    .use($view(mdxElementSchema.node, () => elementView({ render })))
    .use(typeBelowComponent)
    .use(keepComponents(onRefused));
}
