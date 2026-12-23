import { parserCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { textSchema } from '@milkdown/kit/preset/commonmark';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { $markSchema, $node, $nodeSchema, $remark } from '@milkdown/kit/utils';
import remarkMdx from 'remark-mdx';
import type { Islands } from './islands';
import { EDGE_SPACE, remarkMdxNodes, type AtomKind } from './remark-mdx-nodes';

type Spans = ([number, number] | null)[];

const attr = (dom: HTMLElement, name: string) => dom.getAttribute(`data-${name}`) ?? '';

const tagAttrs = {
  open: { default: '', validate: 'string' },
  close: { default: '', validate: 'string' },
} as const;

const atomAttrs = {
  kind: { default: 'jsx' as AtomKind, validate: 'string' },
  value: { default: '', validate: 'string' },
} as const;

const atomFromDom = (dom: HTMLElement) => ({ kind: attr(dom, 'kind'), value: attr(dom, 'value') });
const tagsFromDom = (dom: HTMLElement) => ({ open: attr(dom, 'open'), close: attr(dom, 'close') });

export const mdxAtomSchema = $nodeSchema('mdx_atom', () => ({
  group: 'block',
  atom: true,
  attrs: atomAttrs,
  parseDOM: [{ tag: 'div[data-type="mdx_atom"]', getAttrs: atomFromDom }],
  toDOM: (node) => [
    'div',
    { 'data-type': 'mdx_atom', 'data-kind': node.attrs.kind, 'data-value': node.attrs.value },
  ],
  parseMarkdown: {
    match: (node) => node.type === 'mdxAtom',
    runner: (state, node, type) => {
      state.addNode(type, { kind: node.kind, value: node.value });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_atom',
    runner: (state, node) => {
      state.addNode('mdxAtom', undefined, node.attrs.value);
    },
  },
}));

export const mdxInlineAtomSchema = $nodeSchema('mdx_inline_atom', () => ({
  group: 'inline',
  inline: true,
  atom: true,
  attrs: atomAttrs,
  parseDOM: [{ tag: 'span[data-type="mdx_inline_atom"]', getAttrs: atomFromDom }],
  toDOM: (node) => [
    'span',
    { 'data-type': 'mdx_inline_atom', 'data-kind': node.attrs.kind, 'data-value': node.attrs.value },
  ],
  parseMarkdown: {
    match: (node) => node.type === 'mdxInlineAtom',
    runner: (state, node, type) => {
      state.addNode(type, { kind: node.kind, value: node.value });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_inline_atom',
    runner: (state, node) => {
      state.addNode('mdxInlineAtom', undefined, node.attrs.value);
    },
  },
}));

/** The element as it was loaded, by its source. A container is re-serialized on every edit inside it. */
const loadedElements = new WeakMap<Ctx, Map<string, ProseNode | null>>();

function loadedElement(ctx: Ctx, source: string): ProseNode | null {
  let cache = loadedElements.get(ctx);
  if (!cache) loadedElements.set(ctx, (cache = new Map()));
  let element = cache.get(source);
  if (element === undefined) {
    element = ctx.get(parserCtx)(source)?.firstChild ?? null;
    cache.set(source, element);
  }
  return element;
}

/** The source text of each child that is still what was loaded, or `null` for a child to serialize. */
function untouchedChildren(ctx: Ctx, node: ProseNode): (string | null)[] {
  const { source, spans } = node.attrs as { source: string; spans: Spans | null };
  const loaded = source && spans ? loadedElement(ctx, source) : null;
  const usable = loaded && spans && loaded.childCount === spans.length ? loaded : null;
  let next = 0;
  return node.children.map((child) => {
    if (!usable || !spans) return null;
    for (let i = next; i < usable.childCount; i++) {
      if (!usable.child(i).eq(child)) continue;
      next = i + 1;
      const span = spans[i];
      return span ? source.slice(...span) : null;
    }
    return null;
  });
}

export const mdxElementSchema = $nodeSchema('mdx_element', (ctx) => ({
  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,
  attrs: {
    ...tagAttrs,
    source: { default: '', validate: 'string' },
    spans: { default: null },
  },
  parseDOM: [{ tag: 'div[data-type="mdx_element"]', getAttrs: tagsFromDom }],
  toDOM: (node) => [
    'div',
    { 'data-type': 'mdx_element', 'data-open': node.attrs.open, 'data-close': node.attrs.close },
    0,
  ],
  parseMarkdown: {
    match: (node) => node.type === 'mdxElement',
    runner: (state, node, type) => {
      const { open, close, source = '', spans = null } = node;
      state.openNode(type, { open, close, source, spans }).next(node.children).closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_element',
    runner: (state, node) => {
      const { open, close, source, spans } = node.attrs;
      state.openNode('mdxElement', undefined, { open, close, source, spans });
      untouchedChildren(ctx, node).forEach((text, index) => {
        if (text === null) state.next(node.child(index));
        else state.addNode('mdxVerbatim', undefined, text);
      });
      state.closeNode();
    },
  },
}));

export const mdxTextElementSchema = $nodeSchema('mdx_text_element', () => ({
  group: 'block',
  content: 'inline*',
  defining: true,
  isolating: true,
  attrs: tagAttrs,
  parseDOM: [{ tag: 'div[data-type="mdx_text_element"]', getAttrs: tagsFromDom }],
  toDOM: (node) => [
    'div',
    { 'data-type': 'mdx_text_element', 'data-open': node.attrs.open, 'data-close': node.attrs.close },
    0,
  ],
  parseMarkdown: {
    match: (node) => node.type === 'mdxTextElement',
    runner: (state, node, type) => {
      state.openNode(type, { open: node.open, close: node.close }).next(node.children).closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_text_element',
    runner: (state, node) => {
      const { open, close } = node.attrs;
      state.openNode('mdxTextElement', undefined, { open, close }).next(node.content).closeNode();
    },
  },
}));

/** An inline element renders as its own tag, so `<a class="x">` looks like it does in the post. */
export const mdxInlineSchema = (islands: Islands) => {
  type Tag = { open: string; close: string; id: string; within: string };
  const around: Tag[] = [];
  return $markSchema('mdx_inline', () => ({
    attrs: { ...tagAttrs, id: { default: '', validate: 'string' }, within: { default: '', validate: 'string' } },
    inclusive: false,
    excludes: '',
    // Before the rules for links, bold and code, which the element may look like.
    parseDOM: [
      {
        tag: '[data-type="mdx_inline"]',
        priority: 200,
        getAttrs: (dom) => ({ ...tagsFromDom(dom), id: attr(dom, 'id'), within: attr(dom, 'within') }),
      },
    ],
    toDOM: (mark) => {
      const dom = islands.shell(mark.attrs.open) ?? document.createElement('span');
      dom.dataset.type = 'mdx_inline';
      dom.dataset.open = mark.attrs.open;
      dom.dataset.close = mark.attrs.close;
      dom.dataset.id = mark.attrs.id;
      dom.dataset.within = mark.attrs.within;
      return { dom, contentDOM: dom };
    },
    parseMarkdown: {
      match: (node) => node.type === 'mdxInline',
      runner: (state, node, type) => {
        const { open, close, id, within } = node as unknown as Tag;
        const tag = { open, close, id, within };
        state.openMark(type, tag);
        around.push(tag);
        state.next(node.children);
        around.pop();
        // This closes the elements around it too.
        state.closeMark(type);
        for (const attrs of around) state.openMark(type, attrs);
      },
    },
    toMarkdown: {
      match: (mark) => mark.type.name === 'mdx_inline',
      runner: (state, mark) => {
        const { open, close, id, within } = mark.attrs;
        state.withMark(mark, 'mdxInline', undefined, { open, close, id, within });
      },
    },
  }));
};

/** Text whose spaces stay in the inline element they are in. */
export const mdxTextSchema = $node('text', () => {
  const schema = textSchema.schema;
  return {
    ...schema,
    toMarkdown: {
      match: schema.toMarkdown.match,
      runner: (state, node) => {
        const inTagOnly = node.marks.length > 0 && node.marks.every((mark) => mark.type.name === 'mdx_inline');
        const text = node.text!;
        state.addNode('text', undefined, inTagOnly ? text.replace(/^ +| +$/g, (s) => EDGE_SPACE.repeat(s.length)) : text);
      },
    },
  };
});

export const mdxSyntax = $remark('remarkMdx', () => remarkMdx);
export const mdxNodes = $remark('remarkMdxNodes', () => remarkMdxNodes);
