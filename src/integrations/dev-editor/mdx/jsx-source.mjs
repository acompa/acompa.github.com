/**
 * How a JSX element is cut out of an MDX source. The dev server uses this to
 * decide which component instances to render, and the editor uses it to look the
 * rendered result up again, so both sides must agree on `key`.
 */

import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

// The syntax the site itself uses. Without math, the braces of a formula would be expressions.
const parser = unified().use(remarkParse).use(remarkMdx).use(remarkGfm).use(remarkMath);

/** Throws a `VFileMessage` with a line number when `body` is not valid MDX. */
export const parseMdx = (body) => parser.parse(body);

const JSX_TYPES = new Set(['mdxJsxFlowElement', 'mdxJsxTextElement']);
const EXPRESSION_TYPES = new Set(['mdxFlowExpression', 'mdxTextExpression']);

export function isJsx(node) {
  return JSX_TYPES.has(node.type);
}

export function isExpression(node) {
  return EXPRESSION_TYPES.has(node.type);
}

/**
 * The source of `node` without what its list, quote or indentation puts in front of
 * each line. Whatever holds the node adds that again when it is written.
 */
export function nodeSource(node, source) {
  const from = node.position.start.offset;
  const text = source.slice(from, node.position.end.offset);
  const line = source.slice(source.lastIndexOf('\n', from - 1) + 1, from);
  const before = /^(?:[ \t>]|[-+*][ \t]|\d+[.)][ \t])*/.exec(line)[0];
  if (!before || !text.includes('\n')) return text;
  const quotes = before.split('>').length - 1;
  const quoted = new RegExp(`^(?:[ \\t]*>){0,${quotes}}`);
  const indent = new RegExp(`^[ \\t]{0,${before.length - before.lastIndexOf('>') - 1}}`);
  return text.replace(/\n(.*)/g, (_, next) => `\n${next.replace(quoted, '').replace(indent, '')}`);
}

/**
 * `key` is the opening tag for an element with content and the whole element
 * otherwise. What a component renders around its slot depends on nothing else.
 */
export function jsxParts(node, source) {
  const children = node.children ?? [];
  if (children.length === 0) {
    const whole = nodeSource(node, source);
    return { key: whole, open: whole, close: '' };
  }
  const { start, end } = node.position;
  const last = children[children.length - 1].position.end.offset;
  const open = nodeSource({ position: { start, end: children[0].position.start } }, source)
    .replace(/[\s>]*$/, '>');
  const close = source.slice(source.indexOf('</', last), end.offset);
  return { key: open, open, close };
}

/**
 * Split an MDX body into its leading `import`/`export` lines and the post itself.
 * `prelude + content === body` always holds.
 */
export function splitPrelude(body, tree) {
  let end = 0;
  for (const node of tree.children) {
    if (node.type !== 'mdxjsEsm') break;
    end = node.position.end.offset;
  }
  if (end === 0) return { prelude: '', content: body };
  end += /^\s*/.exec(body.slice(end))[0].length;
  return { prelude: body.slice(0, end), content: body.slice(end) };
}
