import { extendListItemSchemaForTask } from '@milkdown/kit/preset/gfm';

/**
 * The editor needs a paragraph at the start of a list item, so `- > quote` gets an empty one.
 * It is left out of the file again.
 */
export const listItem = extendListItemSchemaForTask.extendSchema((prev) => (ctx) => {
  const schema = prev(ctx);
  return {
    ...schema,
    toMarkdown: {
      match: schema.toMarkdown.match,
      runner: (state, node) => {
        const first = node.firstChild;
        const next = node.maybeChild(1)?.type.name;
        const isAdded =
          first?.type.name === 'paragraph' &&
          first.content.size === 0 &&
          next !== undefined &&
          next !== 'paragraph' &&
          node.attrs.checked == null;
        schema.toMarkdown.runner(state, isAdded ? node.copy(node.content.cut(first.nodeSize)) : node);
      },
    },
  };
});
