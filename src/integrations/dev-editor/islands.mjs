import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';
import { isJsx, jsxParts, parseMdx } from './mdx/jsx-source.mjs';

// `<slug>.<hash of the post>.islands.mdx`. The hash makes every version of a post a module of its own.
const ISLANDS_RE = /^(.+)\.[0-9a-f]{12}\.islands\.mdx$/;

function collect(node, body, found) {
  if (node.type === 'mdxjsEsm') found.esm.push(node.value);
  if (isJsx(node)) {
    const { key, close } = jsxParts(node, body);
    found.elements.set(key, { name: node.name ?? '', close });
  }
  for (const child of node.children ?? []) collect(child, body, found);
}

/** An MDX document with the imports of `body` and one island for each distinct JSX tag in it. */
export function islandsDocument(body) {
  const found = { esm: [], elements: new Map() };
  collect(parseMdx(body), body, found);
  const islands = [...found.elements].map(([key, { name, close }]) => {
    const element = close ? `${key}<mdx-slot></mdx-slot>${close}` : key;
    return [
      `<mdx-island data-key={${JSON.stringify(key)}} data-name={${JSON.stringify(name)}}>`,
      element,
      '</mdx-island>',
    ].join('\n\n');
  });
  return [...found.esm, ...islands].join('\n\n') + '\n';
}

/** The module to import for the components of the post as it is on disk now. */
export async function islandsModule(blogDir, slug) {
  const raw = await fs.readFile(path.join(blogDir, `${slug}.mdx`));
  const hash = createHash('sha1').update(raw).digest('hex').slice(0, 12);
  return path.join(blogDir, `${slug}.${hash}.islands.mdx`);
}

/**
 * Serves the modules named by `islandsModule` without a file on disk. They sit next to the
 * post, so its imports resolve and its components go through the same pipeline.
 */
export function createIslandsPlugin({ blogDir }) {
  const slugOf = (id) => {
    const file = id.split('?')[0];
    return path.dirname(file) === blogDir ? ISLANDS_RE.exec(path.basename(file))?.[1] : undefined;
  };
  return {
    name: 'acompa-dev-editor-islands',
    apply: 'serve',
    enforce: 'pre',
    resolveId(id) {
      return slugOf(id) ? id : null;
    },
    async load(id) {
      const slug = slugOf(id);
      if (!slug) return null;
      // Astro replaces the code of a request with a query by its own.
      if (id.includes('?')) return '';
      const raw = await fs.readFile(path.join(blogDir, `${slug}.mdx`), 'utf8');
      return islandsDocument(matter(raw).content);
    },
  };
}
