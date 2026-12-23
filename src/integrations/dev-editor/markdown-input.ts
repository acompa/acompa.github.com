import {
  codeBlockSchema,
  emphasisSchema,
  hrSchema,
  imageSchema,
  inlineCodeSchema,
  linkSchema,
  paragraphSchema,
  strongSchema,
} from '@milkdown/kit/preset/commonmark';
import { footnoteDefinitionSchema, footnoteReferenceSchema } from '@milkdown/kit/preset/gfm';
import type { Ctx } from '@milkdown/kit/ctx';
import { toggleMark } from '@milkdown/kit/prose/commands';
import { imageBlockSchema } from '@milkdown/kit/component/image-block';
import { InputRule, textblockTypeInputRule } from '@milkdown/kit/prose/inputrules';
import { Plugin, TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import { markRule } from '@milkdown/kit/prose';
import { $inputRule, $prose } from '@milkdown/kit/utils';

/** Markdown that Milkdown reads from a file but does not convert while it is typed. */

/** `(url)` and `(url "title")`. The URL can have pairs of parentheses in it. */
const TARGET = String.raw`\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"([^"]*)")?\)$`;

/** `[text](url)` and `[text](url "title")` */
const linkRule = $inputRule(
  (ctx) =>
    new InputRule(new RegExp(String.raw`(?<![!\\])\[([^[\]]+)\]${TARGET}`), (state, match, start, end) => {
      const [, text, href, title] = match;
      const code = inlineCodeSchema.type(ctx);
      const from = start + 1;
      const to = from + text!.length;
      // The text can have code in it, but in ``[text](url)`` all of it is code.
      if (state.doc.rangeHasMark(start, from, code) || state.doc.rangeHasMark(to, end, code)) return null;
      const mark = linkSchema.type(ctx).create({ href, title: title ?? null });
      return state.tr
        .delete(to, end)
        .addMark(from, to, mark)
        .delete(start, from)
        .removeStoredMark(mark.type);
    }),
);

/** `![alt](url)`. On a line of its own it becomes a block, as it is when the post is opened. */
const imageRule = $inputRule(
  (ctx) =>
    new InputRule(new RegExp(String.raw`(?<!\\)!\[([^[\]]*)\]${TARGET}`), (state, match, start, end) => {
      const [, alt, src, title = ''] = match;
      if (state.doc.rangeHasMark(start, end, inlineCodeSchema.type(ctx))) return null;
      const $start = state.doc.resolve(start);
      const { parent } = $start;
      const block = imageBlockSchema.type(ctx);
      const isAlone = $start.parentOffset === 0 && state.selection.$to.parentOffset === parent.content.size;
      const fits = $start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), block);
      if (parent.type !== paragraphSchema.type(ctx) || !isAlone || !fits) {
        return state.tr.replaceWith(start, end, imageSchema.type(ctx).create({ src, alt, title }));
      }
      const from = $start.before();
      const tr = state.tr.replaceWith(from, $start.after(), [block.create({ src, alt, caption: title }), parent.type.create()]);
      return tr.setSelection(TextSelection.create(tr.doc, from + 2));
    }),
);

const BARE_URL = /(?:^|[\s(])(https?:\/\/[^\s<]*[^\s<?!.,:;*_~'")\]])[?!.,:;*_~'")\]]*$/;

/** Makes a link of a URL that ends at the cursor. */
function linkUrl(state: EditorState, ctx: Ctx) {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
  const match = BARE_URL.exec(before);
  if (!match) return null;
  let href = match[1]!;
  // The last parenthesis is part of `/wiki/Foo_(bar)`, but not of `(see https://a.b)`.
  if (href.split('(').length > href.split(')').length && before[before.indexOf(href, match.index) + href.length] === ')') href += ')';
  const from = $from.start() + before.indexOf(href, match.index);
  const to = from + href.length;
  const link = linkSchema.type(ctx);
  if (state.doc.rangeHasMark(from, to, link) || state.doc.rangeHasMark(from, to, inlineCodeSchema.type(ctx))) return null;
  return state.tr.addMark(from, to, link.create({ href, title: null })).removeStoredMark(link);
}

/** `https://…`, once a space or Enter follows it. */
const urlLinks = $prose(
  (ctx) =>
    new Plugin({
      props: {
        handleTextInput(view, _from, _to, text) {
          const tr = text === ' ' ? linkUrl(view.state, ctx) : null;
          if (!tr) return false;
          view.dispatch(tr.insertText(' ').removeMark(tr.selection.from - 1, tr.selection.from, linkSchema.type(ctx)));
          return true;
        },
        handleKeyDown(view, event) {
          const tr = event.key === 'Enter' && !event.isComposing ? linkUrl(view.state, ctx) : null;
          if (tr) view.dispatch(tr);
          return false;
        },
      },
    }),
);

/** `[^label]` */
const footnoteReferenceRule = $inputRule(
  (ctx) =>
    new InputRule(/\[\^([^\]\s]+)\]$/, (state, match, start, end) => {
      if (state.doc.rangeHasMark(start, end, inlineCodeSchema.type(ctx))) return null;
      return state.tr.replaceWith(start, end, footnoteReferenceSchema.type(ctx).create({ label: match[1] }));
    }),
);

/** `[^label]: ` at the start of a paragraph, where `[^label]` has already become a reference. */
const footnoteDefinitionRule = $inputRule(
  (ctx) =>
    new InputRule(/^\ufffc:\s$/, (state, _match, start) => {
      const $start = state.doc.resolve(start);
      const reference = $start.parent.firstChild;
      if ($start.parent.type !== paragraphSchema.type(ctx)) return null;
      if (reference?.type !== footnoteReferenceSchema.type(ctx)) return null;
      const definition = footnoteDefinitionSchema.type(ctx);
      if (!$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), definition)) return null;
      const paragraph = $start.parent.type.create(null, $start.parent.slice(state.selection.$to.parentOffset).content);
      const from = $start.before();
      const tr = state.tr.replaceWith(
        from,
        $start.after(),
        definition.create({ label: reference.attrs.label }, paragraph),
      );
      return tr.setSelection(TextSelection.create(tr.doc, from + 2));
    }),
);

/** `*text*`. Milkdown's own rule also takes the stars of `2 * 3 * 4` and `2*3*4`. */
const emphasisRule = $inputRule((ctx) =>
  markRule(/(?<![*\w\\])\*((?![*\s])[^*]*[^*\s])\*$/, emphasisSchema.type(ctx)),
);

/** `---`. Milkdown's own rule leaves the cursor above the line. */
const ruleRule = $inputRule(
  (ctx) =>
    new InputRule(/^(?:---|___\s|\*\*\*\s)$/, (state, _match, start) => {
      const $start = state.doc.resolve(start);
      const rule = hrSchema.type(ctx);
      if ($start.parent.type !== paragraphSchema.type(ctx)) return null;
      const after = $start.parent.type.create(null, $start.parent.slice(state.selection.$to.parentOffset).content);
      if (!$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), rule)) return null;
      const from = $start.before();
      const tr = state.tr.replaceWith(from, $start.after(), [rule.create(), after]);
      return tr.setSelection(TextSelection.create(tr.doc, from + 2));
    }),
);

/** A code fence whose language has more than lowercase letters in it, such as `c++` or `python3`. */
const codeFenceRule = $inputRule((ctx) =>
  textblockTypeInputRule(/^```([\w+#.-]+)[\s\n]$/, codeBlockSchema.type(ctx), (match) => ({ language: match[1] })),
);

/** Text up to a closing `marker`, as it is after the cursor when the opening one is typed last. */
function closedBy(marker: string) {
  const char = `\\${marker[0]}`;
  const inner = `[^${char}\\s\\ufffc](?:[^${char}\\ufffc]*[^${char}\\s\\ufffc])?`;
  // `_` inside a word, as in snake_case, is not a marker.
  const end = marker[0] === '_' ? '(?!\\w)' : `(?!${char})`;
  return new RegExp(`^(${inner})${char.repeat(marker.length)}${end}`);
}

/**
 * Markers around text that is already there. They work on a selection, and also when the
 * closing marker was typed before the opening one.
 */
const surround = $prose((ctx) => {
  const code = inlineCodeSchema.type(ctx);
  const emphasis = emphasisSchema.type(ctx);
  const strong = strongSchema.type(ctx);
  const markers = [
    { marker: '**', mark: strong },
    { marker: '__', mark: strong },
    { marker: '*', mark: emphasis },
    { marker: '_', mark: emphasis },
    { marker: '`', mark: code },
  ].map((entry) => ({ ...entry, closed: closedBy(entry.marker) }));

  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        const { state } = view;
        if (!(state.selection instanceof TextSelection)) return false;
        const { $from, $to, empty } = state.selection;
        const typed = markers.filter(({ marker }) => marker[0] === text);
        if (!typed.length || !$from.sameParent($to) || $from.parent.type.spec.code) return false;

        if (!empty) {
          if (text === '`') return toggleMark(code)(state, view.dispatch);
          // The first `*` makes the selection italic, and a second one makes it bold.
          const italic = state.doc.rangeHasMark(from, to, emphasis);
          const bold = state.doc.rangeHasMark(from, to, strong);
          const tr = state.tr.removeMark(from, to, emphasis).removeMark(from, to, strong);
          if (italic) tr.addMark(from, to, strong.create());
          else if (!bold) tr.addMark(from, to, emphasis.create());
          view.dispatch(tr);
          return true;
        }

        if (from !== to) return false;
        const { parent, parentOffset } = $from;
        const before = parent.textBetween(0, parentOffset, undefined, '\ufffc') + text;
        const after = parent.textBetween(parentOffset, parent.content.size, undefined, '\ufffc');
        for (const { marker, mark, closed } of typed) {
          const word = closed.exec(after)?.[1];
          const outside = before.slice(0, -marker.length);
          if (!word || !before.endsWith(marker) || outside.endsWith(text)) continue;
          if (text === '_' && /\w$/.test(outside)) continue;
          // With an odd number of markers before it, this one closes instead of opens.
          if ((outside.split(marker).length - 1) % 2 === 1) continue;
          const end = from + word.length;
          // Between backticks it is not a marker.
          if (state.doc.rangeHasMark(end, end + marker.length, code)) continue;
          view.dispatch(
            state.tr
              .delete(end, end + marker.length)
              .addMark(from, end, mark.create())
              .delete(from - (marker.length - 1), from),
          );
          return true;
        }
        return false;
      },
    },
  });
});

/** Markdown between backticks is code, so it is not converted. Neither is it while the last backtick is still to come. */
const literalCode = $prose((ctx) => {
  const code = inlineCodeSchema.type(ctx);
  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        const { state } = view;
        if (!(state.selection instanceof TextSelection)) return false;
        const { $from, $to } = state.selection;
        const { parent, parentOffset } = $from;
        if (text === '`' || !$from.sameParent($to) || parent.type.spec.code) return false;
        let backticks = 0;
        parent.nodesBetween(0, parentOffset, (node, pos) => {
          if (node.isText && !code.isInSet(node.marks)) backticks += node.text!.slice(0, parentOffset - pos).split('`').length - 1;
        });
        const isFence = parent.textContent.startsWith('```');
        const isOpen = backticks % 2 === 1 && !isFence;
        if (!isOpen && !code.isInSet(state.storedMarks ?? $from.marks())) return false;
        view.dispatch(state.tr.insertText(text, from, to).scrollIntoView());
        return true;
      },
    },
  });
});

/** The checkbox of a task is drawn in the margin of its list item, outside the text. */
const taskCheckbox = $prose(
  () =>
    new Plugin({
      props: {
        handleDOMEvents: {
          mousedown(view, event) {
            const item = event.target as HTMLElement;
            if (item.dataset?.itemType !== 'task') return false;
            const $inside = view.state.doc.resolve(view.posAtDOM(item, 0));
            event.preventDefault();
            view.dispatch(
              view.state.tr.setNodeAttribute($inside.before(), 'checked', !$inside.parent.attrs.checked),
            );
            return true;
          },
        },
      },
    }),
);

export const markdownInput = [
  linkRule,
  imageRule,
  footnoteDefinitionRule,
  footnoteReferenceRule,
  ruleRule,
  codeFenceRule,
  emphasisRule,
  literalCode,
  urlLinks,
  surround,
  taskCheckbox,
].flat();
