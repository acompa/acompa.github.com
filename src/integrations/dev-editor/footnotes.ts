import { $remark } from '@milkdown/kit/utils';
import type { FootnoteReference, Nodes, Parent, PhrasingContent, Root, Text } from 'mdast';

/** `[^label]` in the text, and in the source, where a backslash before it makes it text. */
const IN_TEXT = /\[\^([^\]\s]+)\]/g;
const IN_SOURCE = /(\\?)\[\^([^\]\s]+)\]/g;

function splitText(node: Text, source: string): PhrasingContent[] {
  const found = [...node.value.matchAll(IN_TEXT)];
  if (!found.length || !node.position) return [node];
  const written = [...source.slice(node.position.start.offset, node.position.end.offset).matchAll(IN_SOURCE)];
  if (written.length !== found.length) return [node];

  const parts: PhrasingContent[] = [];
  let from = 0;
  found.forEach((match, i) => {
    const label = match[1]!;
    const [, escape, writtenLabel] = written[i]!;
    if (escape || writtenLabel !== label) return;
    if (match.index > from) parts.push({ type: 'text', value: node.value.slice(from, match.index) });
    parts.push({ type: 'footnoteReference', identifier: label, label } as FootnoteReference);
    from = match.index + match[0].length;
  });
  if (!parts.length) return [node];
  if (from < node.value.length) parts.push({ type: 'text', value: node.value.slice(from) });
  return parts;
}

/** Markdown reads `[^1]` as text until its note is written. Here it is a reference from the start, so it is never escaped. */
function openReferences(parent: Parent, source: string) {
  parent.children = parent.children.flatMap((child): Nodes[] => {
    if (child.type === 'text') return splitText(child, source);
    if ('children' in child) openReferences(child, source);
    return [child];
  }) as Parent['children'];
}

export const footnotes = $remark('remarkOpenReferences', () => () => (tree: Root, file) => openReferences(tree, String(file)));
