import { isHistoryTransaction } from '@milkdown/kit/prose/history';
import type { Mark, Node as ProseNode } from '@milkdown/kit/prose/model';
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';

/** Editing text never takes away the component or tag around it. That is done in the source. */

const isHtml = (node: ProseNode) => node.type.name === 'html';
const isComponent = (node: ProseNode) => node.type.name.startsWith('mdx_') || isHtml(node);
/** A line of HTML in a `.md` post, such as a video. */
const isHtmlLine = (node: ProseNode) =>
  node.isTextblock && node.children.some(isHtml) && node.children.every((child) => isHtml(child) || !child.textContent.trim() && child.isText);
const tagsIn = (marks: readonly Mark[]) => marks.filter((mark) => mark.type.name === 'mdx_inline');

/** When a component is selected, moves the cursor out of it: to a new paragraph below, or behind it in the line. So for a line of HTML. */
export function leaveComponent(tr: Transaction): Transaction | null {
  const { selection } = tr;
  const { $to } = selection;
  const selected = selection instanceof NodeSelection ? selection.node : null;
  const inHtmlLine = isHtmlLine($to.parent) && (selected || selection.empty);
  if (!inHtmlLine && !(selected && (isComponent(selected) || selected.type.name === 'footnote_reference'))) return null;
  if (selected?.isInline && !inHtmlLine) return tr.setSelection(TextSelection.create(tr.doc, $to.pos));
  const below = inHtmlLine ? $to.after() : $to.pos;
  tr.insert(below, tr.doc.type.schema.nodes.paragraph!.create());
  return tr.setSelection(TextSelection.create(tr.doc, below + 1));
}

/** Typing while a component is selected goes below it instead of replacing it. */
export const typeBelowComponent = $prose(
  () =>
    new Plugin({
      props: {
        handleTextInput(view, _from, _to, text) {
          const tr = leaveComponent(view.state.tr);
          if (!tr) return false;
          view.dispatch(tr.insertText(text).scrollIntoView());
          return true;
        },
      },
    }),
);

/** The inline tags that all of the selected text is in. */
function tagsAroundSelection({ doc, selection }: EditorState): Mark[] {
  let tags: Mark[] | null = null;
  doc.nodesBetween(selection.from, selection.to, (node) => {
    if (!node.isInline) return;
    const own = tagsIn(node.marks);
    tags = tags ? tags.filter((tag) => tag.isInSet(own)) : own;
  });
  return tags ?? [];
}

/**
 * Text that replaces the last word or all of `<a href="#x">text</a>` stays in the tag, and so does
 * what is typed after a deletion there. ProseMirror takes the end of a tag to be outside of it.
 */
export const stayInTag = $prose(
  () =>
    new Plugin({
      appendTransaction(transactions, before, state) {
        const { $from: $cursor, empty } = state.selection;
        if (!empty || !transactions.some((tr) => tr.docChanged) || transactions.some(isHistoryTransaction)) return null;

        const { $from, $to, from } = before.selection;
        if (!$from.sameParent($to)) return null;
        const deleted = state.doc.content.size < before.doc.content.size;
        const tags = before.selection.empty
          ? tagsIn(before.storedMarks ?? (deleted ? ($from.nodeBefore?.marks ?? []) : []))
          : tagsAroundSelection(before);
        if (!tags.length) return null;

        const tr = state.tr;
        if (!before.selection.empty && $cursor.pos > from) {
          if (!$cursor.sameParent(state.doc.resolve(from))) return null;
          for (const tag of tags) tr.addMark(from, $cursor.pos, tag);
        }
        const marks = tr.selection.$from.marks();
        if (tags.every((tag) => tag.isInSet(marks))) return tr.docChanged ? tr : null;
        return tr.setStoredMarks(tags.reduce((set, tag) => tag.addToSet(set), marks));
      },
    }),
);

/** Counts a line of HTML once more, so that joining it with the text next to it is refused too. */
function countComponents(doc: ProseNode) {
  let count = 0;
  doc.descendants((node) => {
    if (isComponent(node)) count += 1;
    if (isHtmlLine(node)) count += 1;
  });
  return count;
}

/** Refuses a change that would remove a component. Undo may take back one that was pasted. */
export const keepComponents = (onRefused: () => void) =>
  $prose(
    () =>
      new Plugin({
        filterTransaction(tr, state) {
          if (!tr.docChanged || isHistoryTransaction(tr)) return true;
          if (countComponents(tr.doc) >= countComponents(state.doc)) return true;
          onRefused();
          return false;
        },
        props: {
          // `## ` and a code fence would turn `<h3 id="x">` into another block, so there they are text.
          handleTextInput(view, from, to, text) {
            const { $from } = view.state.selection;
            if (text !== ' ' || $from.parent.type.name !== 'mdx_text_element') return false;
            if (!/^(?:#{1,6}|```\S*)$/.test($from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc'))) return false;
            view.dispatch(view.state.tr.insertText(text, from, to));
            return true;
          },
        },
      }),
  );
