import type { Node, Parent, Root } from 'mdast';
import type { Handle, State } from 'mdast-util-to-markdown';
import type { Plugin } from 'unified';
import { isExpression, isJsx, jsxParts } from './jsx-source.mjs';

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
  /** `[from, to]` of each child in `source`. */
  spans?: [number, number][];
}

/** A child whose text is taken from the source instead of being serialized. */
export interface MdxVerbatimNode extends Node {
  type: 'mdxVerbatim';
  value: string;
}

const isBlank = (node: Node) => node.type === 'text' && !(node as Node & { value: string }).value.trim();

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
    value: source.slice(node.position!.start.offset, node.position!.end.offset),
    position: node.position,
  } as Node;
}

function convert(node: Node, source: string): Node {
  const flow = node.type.includes('Flow') || (node as { flow?: boolean }).flow === true;

  if (node.type === 'mdxjsEsm') return atom(node, source, 'esm', true);
  if (isExpression(node)) return atom(node, source, 'expression', flow);

  if ('children' in node && node.type !== 'paragraph' && node.type !== 'heading') {
    unravel(node as Parent);
  }

  if (!isJsx(node)) {
    if ('children' in node) {
      const parent = node as Parent;
      parent.children = parent.children.map((child) => convert(child, source)) as Parent['children'];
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
    children: node.children.map((child) => convert(child, source)) as Parent['children'],
    position: node.position,
  };
  if (holdsBlocks && node.position!.start.column === 1) {
    element.source = source.slice(from, node.position!.end.offset);
    element.spans = node.children.map((child) => [
      child.position!.start.offset! - from,
      child.position!.end.offset! - from,
    ]);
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

/** What was between two children in the source, when that still separates them. */
function originalGap(node: MdxElementNode, index: number) {
  const { source, spans, children } = node;
  if (!source || !spans || spans.length !== children.length) return null;
  const left = children[index - 1];
  const right = children[index];
  if (!left || !right || !keepsOwnLine.has(left.type) || !keepsOwnLine.has(right.type)) return null;
  return source.slice(spans[index - 1]![1], spans[index]![0]);
}

const blockElement: Handle = (node: MdxElementNode, _parent, state: State, info) => {
  let text = '';
  state.indexStack.push(-1);
  node.children.forEach((child, index) => {
    state.indexStack[state.indexStack.length - 1] = index;
    const written = state.handle(child, node as never, state, { ...info, before: '\n', after: '\n' });
    if (!written) return;
    text += (text ? (originalGap(node, index) ?? '\n\n') : '') + written;
  });
  state.indexStack.pop();
  return `${node.open}\n\n${text}\n\n${node.close}`;
};

/** Runs after `remark-mdx`. */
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
    },
  });
  return (tree, file) => convert(tree, String(file.value)) as Root;
};
