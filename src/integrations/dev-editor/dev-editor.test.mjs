import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { islandsDocument } from './islands.mjs';
import { parseMdx, splitPrelude } from './mdx/jsx-source.mjs';
import { createPost, parsePost, updatePost } from './post-file.mjs';

const blogDir = new URL('../../src/content/blog/', import.meta.url);

test('saving a post without a change keeps every byte', () => {
  for (const file of fs.readdirSync(blogDir)) {
    const raw = fs.readFileSync(new URL(file, blogDir), 'utf8');
    const { frontmatter, body } = parsePost(raw, file);
    const saved = updatePost(raw, file, frontmatter, body);
    assert.equal(saved, raw.endsWith('\n') ? raw : `${raw}\n`, file);
  }
});

test('a frontmatter change rewrites only its own line', () => {
  const raw = "---\ntitle: 'It ends in ---'\ndescription: >\n  Two\n  lines\npubDate: 2026-01-02\ntags: [a]\ndraft: true\n---\n\nBody\n";
  const { frontmatter, body } = parsePost(raw, 'x');
  assert.equal(frontmatter.title, 'It ends in ---');
  assert.equal(body, 'Body\n');

  const published = updatePost(raw, 'x', { ...frontmatter, draft: false }, body);
  assert.equal(published, raw.replace('draft: true\n', ''));

  const described = updatePost(raw, 'x', { ...frontmatter, description: 'One' }, body);
  assert.equal(described, raw.replace('description: >\n  Two\n  lines\n', 'description: "One"\n'));

  const unlisted = updatePost(raw, 'x', { ...frontmatter, unlisted: true }, body);
  assert.equal(unlisted, raw.replace('draft: true\n', 'draft: true\nunlisted: true\n'));
});

test('a new post reads back as it was written', () => {
  const fields = { title: 'A "b"', description: '', pubDate: '2026-01-02', draft: true };
  const { frontmatter, body } = parsePost(createPost(fields, 'Hi'), 'x');
  assert.deepEqual({ ...fields, ...frontmatter }, frontmatter);
  assert.equal(body, 'Hi\n');
});

test('imports are kept apart from the text, and math is not read as MDX expressions', () => {
  const body = "import A from './A.astro';\n\n{/* note */}\n\n$$\n\\frac{1}{N}\n$$\n";
  const { prelude, content } = splitPrelude(body, parseMdx(body));
  assert.equal(prelude, "import A from './A.astro';\n\n");
  assert.equal(prelude + content, body);
});

test('each distinct tag is rendered once, with a slot in place of its content', () => {
  const doc = islandsDocument(
    'import A from "./A.astro";\n\n<A x="1">\n\nOne\n\n</A>\n\n<A x="1">\n\nTwo\n\n</A>\n\n<A />\n',
  );
  assert.equal(doc.match(/<mdx-island /g).length, 2);
  assert.match(doc, /^import A from ".\/A.astro";/);
  assert.match(doc, /<A x="1"><mdx-slot><\/mdx-slot><\/A>/);
  assert.doesNotMatch(doc, /One|Two/);
});
