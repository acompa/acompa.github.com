import { parserCtx } from '@milkdown/kit/core';
import { paragraphSchema } from '@milkdown/kit/preset/commonmark';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
import { $prose, $remark } from '@milkdown/kit/utils';
import type { Nodes, Root, Table } from 'mdast';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import type { Handle } from 'mdast-util-to-markdown';

/** A bare `|` in a formula would end the cell, and `\|` is another sign. */
function keepFormulasInCells(node: Nodes): Nodes {
  if ((node.type as string) === 'inlineMath') {
    const math = node as Nodes & { value: string };
    return { ...math, value: math.value.replace(/\\[\s\S]|\|/g, (part) => (part === '|' ? '\\vert ' : part)) } as Nodes;
  }
  return 'children' in node ? ({ ...node, children: node.children.map(keepFormulasInCells) } as Nodes) : node;
}

/** Writes `| --- |` below the header, as people do, where the default is `| - |`. */
const tableAsIs = gfmTableToMarkdown({ tablePipeAlign: false }).handlers!.table!;
export const writeTable: Handle = (node, ...rest) =>
  tableAsIs(keepFormulasInCells(node), ...rest).replace(/\n.*/, (delimiters) => delimiters.replace(/-+/g, '---'));

/** Markdown allows rows without their last cells. ProseMirror would add those cells at the start. */
function fillRows(node: Nodes) {
  if (node.type === 'table') {
    const { children: rows } = node as Table;
    const width = rows[0]!.children.length;
    for (const row of rows) while (row.children.length < width) row.children.push({ type: 'tableCell', children: [] });
  } else if ('children' in node) node.children.forEach(fillRows);
}
const fullRows = $remark('remarkFullRows', () => () => (tree: Root) => fillRows(tree));

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|');

/** `| a | b |` and `| --- | --- |` below it become a table at Enter. */
const typedTable = $prose(
  (ctx) =>
    new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return false;
          const { state } = view;
          const { $from, empty } = state.selection;
          const { parent } = $from;
          const isLine = (node: typeof parent | null) => node?.type === paragraphSchema.type(ctx) && node.children.every((child) => child.isText && !child.marks.length);
          if (!empty || !isLine(parent) || $from.parentOffset < parent.content.size) return false;
          if (!/^\|(?:\s*:?-+:?\s*\|)+\s*$/.test(parent.textContent)) return false;
          const header = $from.node(-1).maybeChild($from.index(-1) - 1);
          if (!header || !isLine(header) || !/^\|.*\|\s*$/.test(header.textContent)) return false;
          const columns = cells(parent.textContent).length;
          if (cells(header.textContent).length !== columns) return false;

          const table = ctx.get(parserCtx)(`${header.textContent}\n${parent.textContent}\n${'| '.repeat(columns)}|`)?.firstChild;
          if (table?.type.name !== 'table') return false;
          const from = $from.before() - header.nodeSize;
          const tr = state.tr.replaceWith(from, $from.after(), table);
          // The first cell below the header.
          const row = from + 1 + table.firstChild!.nodeSize;
          view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(row + 1))).scrollIntoView());
          return true;
        },
      },
    }),
);

export const tables = [fullRows, typedTable].flat();
