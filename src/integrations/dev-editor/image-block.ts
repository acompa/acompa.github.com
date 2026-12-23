import { imageBlockSchema } from '@milkdown/kit/component/image-block';

/** Milkdown writes the size of a resized image in its alt text, which the site would read out. Here the alt text is only that. */
export const imageBlock = imageBlockSchema.extendSchema((prev) => (ctx) => {
  const schema = prev(ctx);
  return {
    ...schema,
    parseMarkdown: {
      match: schema.parseMarkdown.match,
      runner: (state, node, type) => {
        const { url, alt, title } = node as unknown as { url: string; alt?: string; title?: string };
        state.addNode(type, { src: url, alt: alt ?? '', caption: title ?? '', ratio: 1 });
      },
    },
    toMarkdown: {
      match: schema.toMarkdown.match,
      runner: (state, node) => {
        const { src, alt, caption } = node.attrs;
        state.openNode('paragraph');
        state.addNode('image', undefined, undefined, { url: src, alt: alt ?? '', title: caption });
        state.closeNode();
      },
    },
  };
});
