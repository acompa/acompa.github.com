import type { Editor } from '@milkdown/kit/core';
import { paragraphSchema } from '@milkdown/kit/preset/commonmark';
import { NodeSelection, Plugin, TextSelection } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';
import type { Islands } from './islands';
import { parseMdx, splitPrelude } from './jsx-source.mjs';
import {
  mdxAtomSchema,
  mdxElementSchema,
  mdxInlineAtomSchema,
  mdxInlineSchema,
  mdxNodes,
  mdxSyntax,
  mdxTextElementSchema,
} from './schema';
import { mdxViews } from './views';

export { Islands } from './islands';

/** Enter in `<h3 id="x">` or `<p class="x">` continues in a paragraph instead of a second element with that tag. */
const leaveTextElement = $prose(
  (ctx) =>
    new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return false;
          const { $from, $to } = view.state.selection;
          if ($from.parent.type !== mdxTextElementSchema.type(ctx) || !$from.sameParent($to)) return false;
          const paragraph = paragraphSchema.type(ctx);
          const tr = view.state.tr.deleteSelection();
          tr.split(tr.selection.from, 1, [{ type: paragraph }]);
          view.dispatch(tr.scrollIntoView());
          return true;
        },
      },
    }),
);

/** Cmd+Left and Cmd+Right stay in the line. ProseMirror goes on to select a component next to it. */
const stayInLine = $prose(
  () =>
    new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (!event.metaKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return false;
          return view.state.selection.empty && view.endOfTextblock(event.key === 'ArrowLeft' ? 'left' : 'right');
        },
      },
    }),
);

/** Typing while a component is selected goes into a paragraph below it instead of replacing it. */
const typeBelowComponent = $prose(
  (ctx) =>
    new Plugin({
      props: {
        handleTextInput(view, _from, _to, text) {
          const { selection, tr, schema } = view.state;
          if (!(selection instanceof NodeSelection) || !selection.node.type.name.startsWith('mdx_')) return false;
          const content = schema.text(text);
          tr.insert(selection.to, selection.node.isInline ? content : paragraphSchema.type(ctx).create(null, content));
          tr.setSelection(TextSelection.near(tr.doc.resolve(selection.to + (selection.node.isInline ? 1 : 2)), -1));
          view.dispatch(tr.scrollIntoView());
          return true;
        },
      },
    }),
);

/** Teach a Milkdown editor to keep, show and write back MDX. */
export function useMdx(editor: Editor, islands: Islands) {
  editor
    .use(mdxSyntax)
    .use(mdxNodes)
    .use(mdxElementSchema)
    .use(mdxTextElementSchema)
    .use(mdxAtomSchema)
    .use(mdxInlineAtomSchema)
    .use(mdxInlineSchema(islands))
    .use(mdxViews(islands))
    .use(leaveTextElement)
    .use(stayInLine)
    .use(typeBelowComponent);
}

/**
 * Take the leading imports off an MDX body so they cannot be edited by accident.
 * Throws a `VFileMessage` with a line number when the body is not valid MDX.
 */
export function openMdx(body: string) {
  return splitPrelude(body, parseMdx(body));
}
