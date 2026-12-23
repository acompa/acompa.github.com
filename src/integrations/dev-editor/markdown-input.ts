import {
  codeBlockSchema,
  emphasisSchema,
  hrSchema,
  inlineCodeSchema,
  linkSchema,
} from '@milkdown/kit/preset/commonmark';
import { footnoteDefinitionSchema, footnoteReferenceSchema } from '@milkdown/kit/preset/gfm';
import { toggleMark } from '@milkdown/kit/prose/commands';
import { InputRule, textblockTypeInputRule } from '@milkdown/kit/prose/inputrules';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
import { $inputRule, $prose } from '@milkdown/kit/utils';

/** Markdown that Milkdown reads from a file but does not convert while it is typed. */

/** `[text](url)` and `[text](url "title")` */
const linkRule = $inputRule(
  (ctx) =>
    new InputRule(/(?<![!\\])\[([^[\]]+)\]\(([^\s()]+)(?:\s+"([^"]*)")?\)$/, (state, match, start, end) => {
      const [, text, href, title] = match;
      if (state.doc.rangeHasMark(start, end, inlineCodeSchema.type(ctx))) return null;
      const from = start + 1;
      const to = from + text!.length;
      const mark = linkSchema.type(ctx).create({ href, title: title ?? null });
      return state.tr
        .delete(to, end)
        .addMark(from, to, mark)
        .delete(start, from)
        .removeStoredMark(mark.type);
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
    new InputRule(/^\ufffc:\s$/, (state, _match, start, end) => {
      const $start = state.doc.resolve(start);
      const reference = $start.parent.firstChild;
      if (reference?.type !== footnoteReferenceSchema.type(ctx)) return null;
      const definition = footnoteDefinitionSchema.type(ctx);
      if (!$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), definition)) return null;
      const paragraph = $start.parent.type.create();
      const from = $start.before();
      const tr = state.tr.replaceWith(
        from,
        state.doc.resolve(end).after(),
        definition.create({ label: reference.attrs.label }, paragraph),
      );
      return tr.setSelection(TextSelection.create(tr.doc, from + 2));
    }),
);

/** `---`. Milkdown's own rule leaves the cursor above the line. */
const ruleRule = $inputRule(
  (ctx) =>
    new InputRule(/^(?:---|___\s|\*\*\*\s)$/, (state, _match, start) => {
      const $start = state.doc.resolve(start);
      const rule = hrSchema.type(ctx);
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

/**
 * A backtick around text that is already there. It works on a selection, and also when the
 * closing backtick was typed before the opening one.
 */
const surround = $prose((ctx) => {
  const code = inlineCodeSchema.type(ctx);
  const marks = { '`': code, '*': emphasisSchema.type(ctx), _: emphasisSchema.type(ctx) };
  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        const mark = marks[text as keyof typeof marks];
        const { state } = view;
        const { $from, $to, empty } = state.selection;
        if (!mark || !$from.sameParent($to) || $from.parent.type.spec.code) return false;
        if (!empty) return toggleMark(mark)(state, view.dispatch);
        if (text !== '`' || from !== to) return false;

        const after = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, undefined, '\ufffc');
        const word = /^([^`\s\ufffc](?:[^`\ufffc]*[^`\s\ufffc])?)`(?!`)/.exec(after)?.[1];
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
        if (!word || before.endsWith('`') || (before.match(/`/g) ?? []).length % 2 === 1) return false;
        const end = from + word.length;
        view.dispatch(state.tr.delete(end, end + 1).addMark(from, end, code.create()));
        return true;
      },
    },
  });
});

export const markdownInput = [
  linkRule,
  footnoteDefinitionRule,
  footnoteReferenceRule,
  ruleRule,
  codeFenceRule,
  surround,
].flat();
