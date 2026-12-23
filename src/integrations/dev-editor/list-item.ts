import { extendListItemSchemaForTask } from '@milkdown/kit/preset/gfm';

/**
 * The editor needs a paragraph at the start of a list item, so `- > quote` gets an empty one. Joining
 * two items can leave one too. It is left out of the file, where it would break the list.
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
        if (first?.type.name !== 'paragraph' || first.content.size > 0 || next === undefined) {
          schema.toMarkdown.runner(state, node);
          return;
        }
        // Markdown has checkboxes only in front of text.
        const checked = next === 'paragraph' ? node.attrs.checked : null;
        const content = node.content.cut(first.nodeSize);
        schema.toMarkdown.runner(state, node.type.create({ ...node.attrs, checked }, content));
      },
    },
  };
});
