import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx, editorViewOptionsCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import { emphasisStarInputRule, insertHrInputRule, remarkPreserveEmptyLinePlugin } from '@milkdown/kit/preset/commonmark';
import { remarkGFMPlugin } from '@milkdown/kit/preset/gfm';
import { tableBlockConfig } from '@milkdown/kit/component/table-block';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Selection } from '@milkdown/kit/prose/state';
import { $remark } from '@milkdown/kit/utils';
import type { Nodes, Root } from 'mdast';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import type { Handle, Join } from 'mdast-util-to-markdown';
import { codeFence } from './code-fence';
import { footnotes } from './footnotes';
import { useHtmlElements } from './html-elements';
import { imageBlock } from './image-block';
import { listItem } from './list-item';
import { markdownInput } from './markdown-input';
import { Islands, openMdx, useMdx } from './mdx';
import { htmlView } from './html-view';
import { plainTextPaste } from './paste';

/** The colors of the site's Shiki themes, vitesse-light and vitesse-dark. See `editor.css`. */
const codeTheme = [
  EditorView.theme({
    '&': { backgroundColor: 'transparent', color: 'var(--syntax-text)' },
    '.cm-gutters': { display: 'none' },
    '.cm-activeLine': { backgroundColor: 'transparent' },
    '.cm-content': { caretColor: 'var(--text)', padding: '0', fontFamily: 'inherit' },
    '.cm-line': { padding: '0' },
    '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit' },
  }),
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: [tags.comment, tags.quote], color: 'var(--syntax-comment)' },
      { tag: [tags.keyword, tags.tagName, tags.heading, tags.bool, tags.null], color: 'var(--syntax-keyword)' },
      { tag: [tags.string, tags.regexp, tags.link, tags.url], color: 'var(--syntax-string)' },
      { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--syntax-function)' },
      { tag: [tags.number, tags.atom], color: 'var(--syntax-number)' },
      { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--syntax-type)' },
      { tag: [tags.variableName, tags.propertyName, tags.attributeName], color: 'var(--syntax-variable)' },
      { tag: [tags.punctuation, tags.operator, tags.processingInstruction, tags.meta], color: 'var(--syntax-punctuation)' },
      { tag: tags.heading, fontWeight: 'bold' },
      { tag: tags.strong, fontWeight: 'bold' },
      { tag: tags.emphasis, fontStyle: 'italic' },
    ]),
  ),
];

const isEmptyParagraph = (node: Nodes) => node.type === 'paragraph' && !node.children?.length;

/** An empty paragraph has no text of its own, so it adds no blank lines either. */
const joinEmptyParagraphs: Join = (left, right) =>
  isEmptyParagraph(left) || isEmptyParagraph(right) ? 0 : undefined;

/** Leaves `[...]` and `[t]he` as they are typed. Only a bracket that could start a link, note or task is escaped. */
const bracketsAsTyped = (write: Handle): Handle => (...args) =>
  write(...args).replace(/\\\[(?![\^ xX]\]|\^)([^[\]\\]*)\](?![[(:\\])/g, '[$1]');

/** Leaves a URL as it is typed, since the site makes a link of it. A backslash in it would be part of the link. */
const urlsAsTyped = (write: Handle): Handle => (...args) =>
  write(...args).replace(/\bhttps?\\?:\/\/\S*[\w/]/g, (url) => url.replace(/\\([:_&])/g, '$1'));

/** Writes `| --- |` below the header, as people do, where the default is `| - |`. */
const tableAsIs = gfmTableToMarkdown({ tablePipeAlign: false }).handlers!.table!;
const writeTable: Handle = (...args) =>
  tableAsIs(...args).replace(/\n.*/, (delimiters) => delimiters.replace(/-+/g, '---'));

/** A rendered formula hides its source until the source has the focus. See `editor.css`. */
function openFormula(event: MouseEvent) {
  const formula = (event.target as Element).closest('.milkdown-code-block .preview-panel');
  if (!formula) return;
  event.preventDefault();
  formula.closest('.milkdown-code-block')!.querySelector<HTMLElement>('.cm-content')?.focus();
}

export interface LiveEditorOptions {
  root: HTMLElement;
  body: string;
  /** The slug of an MDX post, whose components are rendered in place. */
  mdxSlug: string | null;
  uploadImage: (file: File) => Promise<string>;
  onChange: (body: string) => void;
  /** Called when an edit was refused because it would remove a component. */
  onRefused: () => void;
}

/** A post body that is edited as it is rendered, and read back as Markdown or MDX. */
export class LiveEditor {
  readonly #crepe: Crepe;
  readonly #prelude: string;
  /** What was opened, returned as it is until something changes. */
  readonly #original: string;
  #opened: ProseNode | null = null;

  private constructor(crepe: Crepe, prelude: string, original: string) {
    this.#crepe = crepe;
    this.#prelude = prelude;
    this.#original = original;
  }

  /** Rejects when `body` is not valid MDX. The error has the line in `body`. */
  static async create({ root, body, mdxSlug, uploadImage, onChange, onRefused }: LiveEditorOptions) {
    const { prelude, content } = mdxSlug === null ? { prelude: '', content: body } : openMdx(body);
    const islands = mdxSlug === null ? null : await Islands.load(mdxSlug);

    const crepe = new Crepe({
      root,
      defaultValue: content,
      preserveSource: true,
      features: {
        [Crepe.Feature.Latex]: true,
        // Native lists look the same as the lists in the post.
        [Crepe.Feature.ListItem]: false,
      },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: 'Start writing, or type / for blocks', mode: 'doc' },
        [Crepe.Feature.ImageBlock]: {
          onUpload: uploadImage,
          inlineOnUpload: uploadImage,
          blockOnUpload: uploadImage,
        },
        [Crepe.Feature.CodeMirror]: { languages, theme: codeTheme },
        [Crepe.Feature.Latex]: { katexOptions: { throwOnError: false } },
      },
    });

    // An empty paragraph is a pause in typing, not a `<br />` for the file.
    await crepe.editor.remove([...remarkPreserveEmptyLinePlugin, insertHrInputRule, emphasisStarInputRule].flat());
    crepe.editor
      .config((ctx) => {
        ctx.update(remarkStringifyOptionsCtx, (prev) => ({
          ...prev,
          bullet: '-' as const,
          rule: '-' as const,
          handlers: { ...prev.handlers, text: urlsAsTyped(bracketsAsTyped(prev.handlers!.text!)), table: writeTable },
          join: [...(prev.join ?? []), joinEmptyParagraphs],
        }));
        // Lining up the columns would change every row for an edit in one cell.
        ctx.set(remarkGFMPlugin.options.key, { tablePipeAlign: false });
        ctx.update(editorViewOptionsCtx, (prev) => ({ ...prev, handlePaste: plainTextPaste(ctx, islands !== null) }));
        ctx.update(tableBlockConfig.key, (prev) => ({ ...prev, selectCellOnClick: false }));
      })
      .use(codeFence)
      .use(listItem)
      .use(imageBlock)
      .use(footnotes)
      .use(markdownInput);
    if (islands) useMdx(crepe.editor, islands, onRefused);
    else useHtmlElements(crepe.editor.use(htmlView), onRefused);
    let blocks: number | null = null;
    crepe.editor.use($remark('remarkCountBlocks', () => () => (tree: Root) => void (blocks ??= tree.children.length)));

    const editor = new LiveEditor(crepe, prelude, body);
    let last = body;
    crepe.on((listener) => {
      listener.markdownUpdated(() => {
        const next = editor.body;
        if (next === last) return;
        last = next;
        onChange(next);
      });
    });
    await crepe.create();
    editor.#opened = crepe.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);
    // The parser leaves out a block that does not fit the schema, and the next save would delete it.
    if (editor.#opened.childCount < (blocks ?? 0)) {
      await editor.destroy();
      throw new Error('The live editor cannot show all of it.');
    }
    // By default the first block is selected as a whole when it is a component, and typing replaces it.
    editor.#toStart();
    root.addEventListener('mousedown', openFormula);
    return editor;
  }

  get body(): string {
    const doc = this.#crepe.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);
    if (this.#opened?.eq(doc)) return this.#original;
    const markdown = this.#crepe.getMarkdown();
    // Without a blank line, MDX reads the first paragraph as part of the import above it.
    const joins = markdown && this.#prelude && !/\n[ \t]*\n\s*$/.test(this.#prelude);
    return (joins ? `${this.#prelude.trimEnd()}\n\n` : this.#prelude) + markdown;
  }

  /** Report a change now that would be reported a moment later. */
  flush() {
    this.#crepe.on((listener) => listener.flush());
  }

  /** Put the cursor at the start of the text. */
  focus() {
    this.#toStart();
    this.#crepe.editor.action((ctx) => ctx.get(editorViewCtx).focus());
  }

  #toStart() {
    this.#crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const start = Selection.findFrom(view.state.doc.resolve(0), 1, true);
      if (start) view.dispatch(view.state.tr.setSelection(start).scrollIntoView());
    });
  }

  destroy() {
    return this.#crepe.destroy();
  }
}
