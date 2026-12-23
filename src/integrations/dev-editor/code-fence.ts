import { codeBlockSchema } from '@milkdown/kit/preset/commonmark';

/** A code block that keeps what follows the language, such as `title="x.js" {1}`. Goes after the math of Crepe. */
export const codeFence = codeBlockSchema.extendSchema((prev) => (ctx) => {
  const schema = prev(ctx);
  return {
    ...schema,
    attrs: { ...schema.attrs, meta: { default: null } },
    parseMarkdown: {
      match: schema.parseMarkdown.match,
      runner: (state, node, type) => {
        state.openNode(type, { language: node.lang ?? '', meta: node.meta ?? null });
        if (node.value) state.addText(node.value as string);
        state.closeNode();
      },
    },
    toMarkdown: {
      match: schema.toMarkdown.match,
      runner: (state, node) => {
        const { language, meta } = node.attrs;
        if (language.toLowerCase() === 'latex') state.addNode('math', undefined, node.textContent);
        else state.addNode('code', undefined, node.textContent, { lang: language, meta });
      },
    },
  };
});
