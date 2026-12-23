import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { islandsDocument } from './islands.mjs';
import { nodeSource, parseMdx, splitPrelude } from './mdx/jsx-source.mjs';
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

test('Windows line ends, a byte order mark and quoted keys are kept', () => {
  const unix = '---\n"title": "T"\ndescription: >\n  Two\n  lines\npubDate: 2026-01-02\n---\n\nBody\n';
  const raw = `\ufeff${unix.replace(/\n/g, '\r\n')}`;
  const { frontmatter, body } = parsePost(raw, 'x');
  assert.equal(body, 'Body\n');
  assert.equal(updatePost(raw, 'x', frontmatter, body), raw);

  const saved = updatePost(raw, 'x', { ...frontmatter, title: 'New', description: 'One' }, 'Text\n');
  const wanted = '---\ntitle: "New"\ndescription: "One"\npubDate: 2026-01-02\n---\n\nText\n';
  assert.equal(saved, `\ufeff${wanted.replace(/\n/g, '\r\n')}`);
});

test('every field of every post can be changed, and the rest keeps its text', () => {
  const changes = { title: 'New: "title"', description: 'One', updatedDate: '2026-03-04', draft: true, unlisted: true };
  for (const file of fs.readdirSync(blogDir)) {
    const raw = fs.readFileSync(new URL(file, blogDir), 'utf8');
    const { frontmatter, body } = parsePost(raw, file);
    const saved = parsePost(updatePost(raw, file, { ...frontmatter, ...changes }, body), file);
    assert.deepEqual(saved.frontmatter, { ...frontmatter, ...changes }, file);
    assert.equal(saved.body.trimEnd(), body.trimEnd(), file);
  }
});

test('frontmatter that cannot be changed is refused instead of written', () => {
  const raw = '---\n{ title: T, pubDate: 2026-01-02 }\n---\n\nBody\n';
  const { frontmatter, body } = parsePost(raw, 'x');
  assert.throws(() => updatePost(raw, 'x', { ...frontmatter, title: 'New' }, body));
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

test('a component is read without the prefix of the list or quote that holds it', () => {
  const component = '<A\n  x={`1\n    2`}\n/>';
  const inside = (prefix, rest) => {
    const body = `${prefix}${component.replaceAll('\n', `\n${rest}`)}\n`;
    let node = parseMdx(body);
    while (node.type !== 'mdxJsxFlowElement') node = node.children[0];
    return nodeSource(node, body);
  };
  assert.equal(inside('', ''), component);
  assert.equal(inside('- ', '  '), component);
  assert.equal(inside('> ', '> '), component);
  assert.equal(inside('> - ', '>   '), component);
});
