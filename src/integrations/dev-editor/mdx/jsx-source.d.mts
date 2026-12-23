import type { Node, Parent, Root } from 'mdast';

export interface JsxParts {
  key: string;
  open: string;
  close: string;
}

export function parseMdx(body: string): Root;
export function isJsx(node: Node): node is Parent & { name: string | null };
export function isExpression(node: Node): boolean;
export function jsxParts(node: Node, source: string): JsxParts;
export function splitPrelude(body: string, tree: Root): { prelude: string; content: string };
