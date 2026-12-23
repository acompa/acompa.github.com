import type { Node, Parent, Root } from 'mdast';
import { defaultHandlers, type Handle, type State } from 'mdast-util-to-markdown';
import type { Parser, Plugin } from 'unified';
import { isExpression, isJsx, jsxParts, nodeSource } from './jsx-source.mjs';

/**
 * The MDX syntax tree as the editor sees it. JSX is never taken apart: each node
 * carries the exact source of its tags, and only the Markdown between them is editable.
 *
 * - `mdxAtom` / `mdxInlineAtom`: `<Chart />`, `{expression}`, a late `import`
 * - `mdxElement`: a component around blocks
 * - `mdxTextElement`: a component around one line of text, such as `<p class="x">text</p>`
 * - `mdxInline`: an inline element around text, such as `<a id="x">text</a>`
 */
export type AtomKind = 'jsx' | 'expression' | 'esm';

export interface MdxElementNode extends Parent {
  type: 'mdxElement' | 'mdxTextElement' | 'mdxInline';
  open: string;
  close: string;
  /** Exact source, kept when the element starts its line so untouched children can be reused. */
  source?: string;
  /** `[from, to]` of each child in `source`. An indented child has none, as it is written without its indentation. */
  spans?: ([number, number] | null)[];
  /** Tells an inline element from one with the same tag that it touches or that it is in. */
  id?: string;
}

/** A child whose text is taken from the source instead of being serialized. */
export interface MdxVerbatimNode extends Node {
  type: 'mdxVerbatim';
  value: string;
}

/** The same spaces as in MDX. A non-breaking space is text. */
const isBlank = (node: Node) => node.type === 'text' && /^[ \t\r\n\f]*$/.test((node as Node & { value: string }).value);

/** MDX treats a paragraph that holds nothing but JSX as blocks; do the same. */
function unravel(parent: Parent) {
  parent.children = parent.children.flatMap((child): typeof parent.children => {
    if (child.type !== 'paragraph') return [child];
    const parts = child.children as Node[];
    const jsxOnly = parts.every((part) => isJsx(part) || isExpression(part) || isBlank(part));
    if (!jsxOnly || parts.every(isBlank)) return [child];
    return parts
      .filter((part) => !isBlank(part))
      .map((part) => ({ ...part, flow: true }) as unknown as typeof child);
  });
}

function atom(node: Node, source: string, kind: AtomKind, flow: boolean): Node {
  return {
    type: flow ? 'mdxAtom' : 'mdxInlineAtom',
    kind,
    value: nodeSource(node, source),
    position: node.position,
  } as Node;
}

/** Marks that are equal are joined, so elements with the same tag need something to differ in. */
function numberInline(parent: Parent, depth: number) {
  let previous: MdxElementNode | null = null;
  for (const child of parent.children as Node[]) {
    if (child.type !== 'mdxInline') {
      previous = null;
      continue;
    }
    const inline = child as MdxElementNode;
    const alternate: boolean = previous?.open === inline.open && previous.id === `${depth}a`;
    inline.id = `${depth}${alternate ? 'b' : 'a'}`;
    previous = inline;
  }
}

function convert(node: Node, source: string, depth = 0): Node {
  const flow = node.type.includes('Flow') || (node as { flow?: boolean }).flow === true;

  if (node.type === 'mdxjsEsm') return atom(node, source, 'esm', true);
  if (isExpression(node)) return atom(node, source, 'expression', flow);

  if ('children' in node && node.type !== 'paragraph' && node.type !== 'heading') {
    unravel(node as Parent);
  }

  if (!isJsx(node)) {
    if ('children' in node) {
      const parent = node as Parent;
      parent.children = parent.children.map((child) => convert(child, source, depth)) as Parent['children'];
      numberInline(parent, depth);
    }
    return node;
  }

  if (node.children.length === 0) return atom(node, source, 'jsx', flow);

  const { open, close } = jsxParts(node, source);
  const from = node.position!.start.offset!;
  const holdsBlocks = node.type === 'mdxJsxFlowElement';
  const element: MdxElementNode = {
    type: holdsBlocks ? 'mdxElement' : flow ? 'mdxTextElement' : 'mdxInline',
    open,
    close,
    children: node.children.map((child) => convert(child, source, depth + 1)) as Parent['children'],
    position: node.position,
  };
  numberInline(element, depth + 1);
  if (holdsBlocks && node.position!.start.column === 1) {
    element.source = source.slice(from, node.position!.end.offset);
    element.spans = node.children.map(({ position }) =>
      position!.start.column === 1 ? [position!.start.offset! - from, position!.end.offset! - from] : null,
    );
  }
  return element;
}

const verbatim: Handle = (node: MdxVerbatimNode) => node.value;

const inlineElement: Handle = (node: MdxElementNode, _parent, state, info) => {
  const exit = state.enter('phrasing');
  const text = state.containerPhrasing(node as never, { ...info, before: '>', after: '<' });
  exit();
  return node.open + text + node.close;
};

const keepsOwnLine = new Set(['mdxVerbatim', 'mdxAtom', 'mdxElement', 'mdxTextElement']);

/** Which child of the source each child is. One that was added or changed has none, unless the number of children is the same. */
function sourceIndexes({ source, spans, children }: MdxElementNode): (number | null)[] {
  if (!source || !spans) return children.map(() => null);
  if (spans.length === children.length) return children.map((_, index) => index);
  let next = 0;
  return children.map((child: Node) => {
    if (child.type !== 'mdxVerbatim') return null;
    const { value } = child as MdxVerbatimNode;
    const found = spans.findIndex((span, i) => i >= next && span && source.slice(...span) === value);
    if (found < 0) return null;
    next = found + 1;
    return found;
  });
}

/** What was between two children in the source, when that still separates them. */
function originalGap({ source, spans, children }: MdxElementNode, indexes: (number | null)[], index: number) {
  const left = children[index - 1];
  const right = children[index];
  if (!left || !right || !keepsOwnLine.has(left.type) || !keepsOwnLine.has(right.type)) return null;
  const at = indexes[index - 1];
  if (at == null || indexes[index] !== at + 1) return null;
  const from = spans![at];
  const to = spans![at + 1];
  return from && to ? source!.slice(from[1], to[0]) : null;
}

const blockElement: Handle = (node: MdxElementNode, _parent, state: State, info) => {
  const indexes = sourceIndexes(node);
  let text = '';
  state.indexStack.push(-1);
  node.children.forEach((child, index) => {
    state.indexStack[state.indexStack.length - 1] = index;
    const written = state.handle(child, node as never, state, { ...info, before: '\n', after: '\n' });
    if (!written) return;
    text += (text ? (originalGap(node, indexes, index) ?? '\n\n') : '') + written;
  });
  state.indexStack.pop();
  return `${node.open}\n\n${text}\n\n${node.close}`;
};

/** At the start of a paragraph these words would begin an import or export. */
const paragraph: Handle = (node, parent, state, info) => {
  const text = defaultHandlers.paragraph(node, parent, state, info);
  if (parent?.type === 'listItem' || parent?.type === 'blockquote') return text;
  return text.replace(/^[ie](?=(?:mport|xport)\b)/, (first) => `&#${first.charCodeAt(0)};`);
};

/** Goes after `remark-mdx`. The tree is converted while it still has a position for every node. */
export const remarkMdxNodes: Plugin<[], Root> = function () {
  const data = this.data() as { toMarkdownExtensions?: unknown[] };
  data.toMarkdownExtensions ??= [];
  data.toMarkdownExtensions.push({
    handlers: {
      mdxAtom: verbatim,
      mdxInlineAtom: verbatim,
      mdxVerbatim: verbatim,
      mdxElement: blockElement,
      mdxTextElement: inlineElement,
      mdxInline: inlineElement,
      paragraph,
    },
  });
  const parse = this.parser as Parser<Root>;
  this.parser = (source, file) => convert(parse(source, file), source) as Root;
};
