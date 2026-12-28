import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { isOwnRequest } from './access.mjs';
import { createEditorApiPlugin } from './api.mjs';
import devEditor from './index.mjs';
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

const preview = 'https://studio.example.ts.net:8443';
function request(host, origin, method = 'GET', remoteAddress = '127.0.0.1') {
  return { headers: { host, origin }, method, socket: { remoteAddress, localPort: 4321 } };
}

test('writes require loopback, the editor port and a matching Origin even with a forged Host', () => {
  for (const name of ['localhost', 'blog.localhost', '127.0.0.1', '[::1]']) {
    const host = `${name}:4321`;
    assert.ok(isOwnRequest(request(host)));
    assert.ok(isOwnRequest(request(host, `http://${host}`, 'PUT', '::1')));
    for (const origin of [undefined, '', 'null', host, `https://${host}`, `http://${name}:4322`, 'https://evil.example']) {
      assert.equal(isOwnRequest(request(host, origin, 'POST')), false, `${host} from ${origin}`);
    }
  }
  for (const host of [
    '192.168.1.2:4321', '203.0.113.1:4321', '100.64.0.1:4321', '[fd7a:115c:a1e0::1]:4321',
    'localhost.example:4321', 'localhost:4322', 'evil@localhost:4321', 'studio.example.ts.net:8443', '', undefined,
  ]) {
    assert.equal(isOwnRequest(request(host, `http://${host}`, 'PUT')), false, host);
  }
  const local = request('localhost:4321', 'http://localhost:4321', 'DELETE');
  assert.equal(isOwnRequest({ ...local, socket: { ...local.socket, remoteAddress: '192.168.1.2' } }), false);
  local.headers['x-forwarded-for'] = '127.0.0.1';
  assert.equal(isOwnRequest(local), false);
});

test('Serve is read-only and trusts only the exact configured HTTPS origin over loopback', () => {
  const host = new URL(preview).host;
  assert.ok(isOwnRequest(request(host), preview));
  assert.ok(isOwnRequest(request(host, preview, 'HEAD'), preview));
  for (const origin of ['null', '', `http://${host}`, 'https://studio.example.ts.net', `${preview}/`, 'https://other.example.ts.net:8443']) {
    assert.equal(isOwnRequest(request(host, origin), preview), false, origin);
  }
  for (const other of [
    'localhost:4321', 'studio.example.ts.net', 'studio.example.ts.net.evil:8443',
    'studio.another.ts.net:8443', '100.64.1.2:8443', '[fd7a:115c:a1e0::1]:8443', '192.168.0.1:8443',
  ]) {
    assert.equal(isOwnRequest(request(other), preview), false, other);
  }
  assert.equal(isOwnRequest(request(host, preview, 'GET', '192.168.1.2'), preview), false);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    assert.equal(isOwnRequest(request(host, preview, method), preview), false, method);
  }
});

test('dev rejects LAN bindings and invalid Serve origins before configuring a listener', () => {
  const setup = (host, previewOrigin) => devEditor({ previewOrigin }).hooks['astro:config:setup']({
    command: 'dev', config: { server: { host } },
  });
  for (const host of [true, '0.0.0.0', '::', '192.168.1.2']) {
    assert.throws(() => setup(host), /loopback/);
  }
  for (const origin of [
    'https://*.ts.net', 'http://studio.example.ts.net', 'https://studio.example.ts.net.evil',
    'https://.ts.net', 'https://user@studio.example.ts.net', `${preview}/path`,
  ]) {
    assert.throws(() => setup(false, origin), /HTTPS origin/);
  }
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
  const headers = { Origin: new URL(url).origin };
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 403);
  assert.equal((await fetch(url, { method: 'DELETE', headers: { Origin: preview } })).status, 403);
  const save = async (post, body) => {
    const res = await fetch(url, {
      method: 'PUT',
      headers,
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

  assert.equal((await fetch(url, { method: 'PUT', headers, body: '{' })).ok, false);
  const post = await (await fetch(url)).json();
  assert.equal((await save(post, 'After a failed request\n')).status, 200);
});
