import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createEditorApiPlugin } from './api.mjs';
import { islandsDocument } from './islands.mjs';
import { nodeSource, parseMdx, splitPrelude } from './mdx/jsx-source.mjs';
import { createPost, parsePost, updatePost } from './post-file.mjs';

const blogDir = new URL('../../src/content/blog/', import.meta.url);
/** The posts in Git. A draft that is not added yet can be unfinished. */
const posts = execFileSync('git', ['ls-files', '-z', '*.md', '*.mdx'], { cwd: blogDir, encoding: 'utf8' })
  .split('\0')
  .filter((file) => file && fs.existsSync(new URL(encodeURIComponent(file), blogDir)));

test('saving a post without a change keeps every byte', () => {
  for (const file of posts) {
    const raw = fs.readFileSync(new URL(encodeURIComponent(file), blogDir), 'utf8');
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
  for (const file of posts) {
    const raw = fs.readFileSync(new URL(encodeURIComponent(file), blogDir), 'utf8');
    const { frontmatter, body } = parsePost(raw, file);
    const saved = parsePost(updatePost(raw, file, { ...frontmatter, ...changes }, body), file);
    assert.deepEqual(saved.frontmatter, { ...frontmatter, ...changes }, file);
    assert.equal(saved.body.trimEnd(), body.trimEnd(), file);
  }
});

test('a change in indented frontmatter keeps the indentation', () => {
  const raw = '---\n  title: T\n  pubDate: 2026-01-02\n---\n\nBody\n';
  const { frontmatter, body } = parsePost(raw, 'x');
  const saved = updatePost(raw, 'x', { ...frontmatter, title: 'New', draft: true }, body);
  assert.equal(saved, '---\n  title: "New"\n  pubDate: 2026-01-02\n  draft: true\n---\n\nBody\n');
});

test('one Windows line end in a file does not change the others', () => {
  const raw = '---\ntitle: T\r\npubDate: 2026-01-02\n---\n\nBody\n';
  const { frontmatter } = parsePost(raw, 'x');
  assert.equal(updatePost(raw, 'x', frontmatter, 'Text\n'), '---\ntitle: T\npubDate: 2026-01-02\n---\n\nText\n');
});

test('frontmatter with an error is an error each time it is read', () => {
  const raw = '---\ntitle: a: b\n---\n\nBody\n';
  assert.throws(() => parsePost(raw, 'x'));
  assert.throws(() => parsePost(raw, 'x'));
});

test('frontmatter that cannot be changed is refused instead of written', () => {
  const raw = '---\n{ title: T, pubDate: 2026-01-02 }\n---\n\nBody\n';
  const { frontmatter, body } = parsePost(raw, 'x');
  assert.throws(() => updatePost(raw, 'x', { ...frontmatter, title: 'New' }, body));
});

test('text added to a post that ends at its frontmatter starts below it', () => {
  const raw = '---\ntitle: T\npubDate: 2026-01-02\n---';
  const { frontmatter, body } = parsePost(raw, 'x');
  assert.equal(updatePost(raw, 'x', frontmatter, body), raw);
  assert.equal(updatePost(raw, 'x', frontmatter, 'First\n'), `${raw}\n\nFirst\n`);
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

test('of two saves made from the same version, one is refused', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-editor-'));
  let handle;
  createEditorApiPlugin({ blogDir: dir, imagesDir: dir }).configureServer({ middlewares: { use: (fn) => (handle = fn) } });
  const server = http.createServer((req, res) => handle(req, res, () => res.writeHead(500).end()));
  await new Promise((resolve) => server.listen(0, 'localhost', resolve));
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true });
  });

  const file = path.join(dir, 'post.md');
  fs.writeFileSync(file, createPost({ title: 'T', description: 'D', pubDate: '2026-01-02' }, '\nBody\n'));
  const url = `http://localhost:${server.address().port}/__editor/api/posts/post`;
  const save = async (post, body) => {
    const res = await fetch(url, {
      method: 'PUT',
      body: JSON.stringify({ frontmatter: post.frontmatter, body, baseVersion: post.version }),
    });
    return { body, status: res.status };
  };

  for (let round = 0; round < 20; round += 1) {
    const post = await (await fetch(url)).json();
    const saves = await Promise.all([save(post, `A${round}\n`), save(post, `B${round}\n`)]);
    assert.deepEqual(saves.map((s) => s.status).sort(), [200, 409]);
    const kept = saves.find((s) => s.status === 200);
    assert.equal(parsePost(fs.readFileSync(file, 'utf8'), 'post').body, kept.body);
  }

  assert.equal((await fetch(url, { method: 'PUT', body: '{' })).ok, false);
  const post = await (await fetch(url)).json();
  assert.equal((await save(post, 'After a failed request\n')).status, 200);
});
