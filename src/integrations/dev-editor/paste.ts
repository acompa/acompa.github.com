import { parserCtx, remarkPluginsCtx, schemaCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { inlineCodeSchema } from '@milkdown/kit/preset/commonmark';
import { Fragment, Slice, type Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { ParserState } from '@milkdown/kit/transformer';
import type { Nodes, Root } from 'mdast';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { leaveComponent } from './mdx/keep-tags';
import { remarkMdxNodes } from './mdx/remark-mdx-nodes';

/** Turns HTML into the text it was written as. */
function htmlAsText(node: Nodes) {
  if ('children' in node) node.children.forEach(htmlAsText);
  else if (node.type === 'html') Object.assign(node, { type: 'text' });
}

/** Reads Markdown in which `<T>`, `{x}` and `import` are only text, whatever the post is written in. */
function createTextParser(ctx: Ctx) {
  const remark = unified().use(remarkParse);
  for (const { plugin, options } of ctx.get(remarkPluginsCtx)) {
    if (plugin !== remarkMdx && plugin !== remarkMdxNodes) remark.use(plugin, options);
  }
  remark.use(() => (tree: Root) => htmlAsText(tree));
  return ParserState.create(ctx.get(schemaCtx), remark as never);
}

/** VS Code also puts HTML on the clipboard. For Markdown and plain text, the text is what counts. */
function isPlainText(data: DataTransfer) {
  const vscode = data.getData('vscode-editor-data');
  if (!vscode) return !data.getData('text/html');
  return /"mode":"(?:markdown|plaintext)"/.test(vscode);
}

/** Pastes plain text as Markdown. Milkdown's own handler drops the spaces around it, and reads JSX in it. */
export function plainTextPaste(ctx: Ctx, isMdx: boolean) {
  let parse: ((text: string) => ProseNode | string | null) | null = null;

  return (view: EditorView, event: ClipboardEvent) => {
    const data = event.clipboardData;
    if (!data || data.files.length || view.state.selection.$from.parent.type.spec.code) return false;

    const below = leaveComponent(view.state.tr);
    if (below) view.dispatch(below);

    const text = data.getData('text/plain').replace(/\r\n?/g, '\n');
    if (!text || !isPlainText(data)) return false;

    const { state } = view;
    const { $from } = state.selection;
    const tr = state.tr.setMeta('paste', true);
    const insert = () => {
      view.dispatch(tr.scrollIntoView());
      return true;
    };

    if (inlineCodeSchema.type(ctx).isInSet(state.storedMarks ?? $from.marks())) {
      tr.insertText(text.replace(/\n/g, ' '));
      return insert();
    }

    parse ??= isMdx ? createTextParser(ctx) : ctx.get(parserCtx);
    const doc = parse(text);
    if (!doc || typeof doc === 'string' || !doc.textContent.trim()) {
      if (text.trim()) return false;
      tr.insertText(text.replace(/\n/g, ' '));
      return insert();
    }
    if (doc.childCount > 1 || doc.firstChild!.type.name !== 'paragraph') {
      tr.replaceSelection(Slice.maxOpen(doc.content));
      return insert();
    }

    const space = (spaces: string) => (spaces ? Fragment.from(state.schema.text(spaces)) : Fragment.empty);
    const content = space($from.parentOffset ? /^[ \t]*/.exec(text)![0] : '')
      .append(doc.firstChild!.content)
      .append(space(/[ \t]*$/.exec(text)![0]));
    const only = content.childCount === 1 ? content.firstChild! : null;
    if (only?.isText && !only.marks.length) tr.insertText(only.text!);
    else tr.replaceSelection(new Slice(content, 0, 0));
    return insert();
  };
}
