import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const projectDir = fileURLToPath(new URL('../../', import.meta.url));

const head = (file) => `---\ntitle: "${file.replace(/\.mdx?$/, '')}"\ndescription: "D"\npubDate: 2026-01-01\ndraft: true\n---\n\n`;

function freePort(host) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, host, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Runs `astro dev` on a temporary copy of the site that holds only `posts`, so a test can never
 * write to a real post. `posts` maps a file name to the text below its frontmatter.
 */
export async function startSite(posts, { previewOrigin } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'editor-site-')));
  for (const name of ['src', 'public', 'integrations', 'package.json', 'tsconfig.json']) {
    fs.cpSync(path.join(projectDir, name), path.join(root, name), {
      recursive: true,
      filter: (file) => path.basename(file) !== 'node_modules',
    });
  }
  fs.symlinkSync(path.join(projectDir, 'node_modules'), path.join(root, 'node_modules'));
  fs.copyFileSync(path.join(projectDir, 'astro.config.mjs'), path.join(root, 'site.config.mjs'));
  // The packages are outside of the copy, and their cache belongs to the real dev server.
  fs.writeFileSync(
    path.join(root, 'astro.config.mjs'),
    `import site from './site.config.mjs';
export default { ...site, cacheDir: './.cache/astro', devToolbar: { enabled: false },
  vite: { ...site.vite, cacheDir: './.cache/vite', server: { fs: { strict: false } } } };
`,
  );

  const blogDir = path.join(root, 'src/content/blog');
  fs.rmSync(blogDir, { recursive: true });
  fs.mkdirSync(blogDir);
  const read = (file) => fs.readFileSync(path.join(blogDir, file), 'utf8').slice(head(file).length);
  const write = (file, body) => fs.writeFileSync(path.join(blogDir, file), head(file) + body);
  for (const [file, body] of Object.entries(posts)) write(file, body);

  const host = previewOrigin ? '127.0.0.1' : 'localhost';
  const port = await freePort(host);
  const url = `http://${host}:${port}`;
  let log = '';
  const server = spawn(process.execPath, ['node_modules/astro/astro.js', 'dev', '--port', String(port)], {
    cwd: root,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NODE_TEST_CONTEXT: '', TAILSCALE_PREVIEW_ORIGIN: previewOrigin },
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => (log += data));
  const stopped = new Promise((resolve) => server.once('exit', resolve));

  const stop = async () => {
    server.kill();
    await stopped;
    fs.rmSync(root, { recursive: true, force: true });
  };

  const headers = { host: new URL(previewOrigin ?? url).host };
  const ready = () => new Promise((resolve) => {
    http.get(`${url}/editor/`, { headers }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    }).on('error', () => resolve(false));
  });
  const deadline = Date.now() + 60_000;
  while (!(await ready())) {
    if (server.exitCode !== null || Date.now() > deadline) {
      await stop();
      throw new Error(`The dev server did not start.\n${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  return { url, read, write, stop };
}

export async function startBrowser() {
  try {
    return await chromium.launch();
  } catch (error) {
    throw new Error('Run `npx playwright install chromium-headless-shell` once.', { cause: error });
  }
}

/** The editor as a person uses it: with the mouse and the keyboard. */
export class EditorPage {
  constructor(page, site) {
    this.page = page;
    this.site = site;
    this.keyboard = page.keyboard;
    this.text = page.locator('.milkdown .ProseMirror');
    this.notice = page.locator('#editor-notice');
    this.status = page.locator('#save-status');
  }

  static async open(browser, site, file, { autosave = false } = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    // Fonts from the web only make the tests slower.
    await context.route((url) => url.hostname !== 'localhost', (route) => route.abort());
    const editor = new EditorPage(await context.newPage(), site);
    await editor.page.goto(`${site.url}/editor/?slug=${file.replace(/\.mdx?$/, '')}`);
    await editor.text.waitFor({ timeout: 30_000 });
    await editor.waitForStatus('Saved');
    if (!autosave) await editor.page.locator('#autosave-checkbox').uncheck();
    return editor;
  }

  close() {
    return this.page.context().close();
  }

  async waitForStatus(status) {
    await this.page.waitForFunction(
      (text) => document.querySelector('#save-status').textContent.trim() === text,
      status,
    );
  }

  /** Where `text` is on screen: its start, its end and the middle of its first and last line. */
  async #find(text) {
    const box = await this.text.evaluate((root, wanted) => {
      document.documentElement.style.scrollBehavior = 'auto';
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.data.indexOf(wanted);
        if (at < 0) continue;
        node.parentElement.scrollIntoView({ block: 'center' });
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
        const first = rects[0];
        const last = rects.at(-1);
        return {
          left: first.left,
          top: first.top + first.height / 2,
          right: last.right,
          bottom: last.top + last.height / 2,
        };
      }
      return null;
    }, text);
    if (!box) throw new Error(`"${text}" is not in the editor`);
    return box;
  }

  /** Puts the cursor after `text`. */
  async after(text) {
    const { right, bottom } = await this.#find(text);
    await this.page.mouse.click(right - 0.25, bottom);
    await this.#settle();
  }

  /** Puts the cursor before `text`. */
  async before(text) {
    await this.after(text);
    for (const _ of text) await this.keyboard.press('ArrowLeft');
    await this.#settle();
  }

  async select(text) {
    const { left, top, right, bottom } = await this.#find(text);
    await this.page.mouse.move(left + 0.5, top);
    await this.page.mouse.down();
    await this.page.mouse.move(right - 0.5, bottom, { steps: 5 });
    await this.page.mouse.up();
    await this.#settle();
  }

  /** ProseMirror reads a new selection from the page a moment after it changed. */
  #settle() {
    return this.page.waitForTimeout(80);
  }

  type(text) {
    return this.keyboard.type(text, { delay: 15 });
  }

  async press(...keys) {
    for (const key of keys) {
      await this.keyboard.press(key);
      if (key.startsWith('Arrow')) await this.#settle();
    }
  }

  paste(text, html) {
    return this.text.evaluate(
      (root, [plain, rich]) => {
        const data = new DataTransfer();
        data.setData('text/plain', plain);
        if (rich) data.setData('text/html', rich);
        root.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      },
      [text, html],
    );
  }

  pasteFile(name, type) {
    return this.text.evaluate(
      (root, [fileName, fileType]) => {
        const data = new DataTransfer();
        data.items.add(new File(['x'], fileName, { type: fileType }));
        root.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      },
      [name, type],
    );
  }

  /** Saves with the keyboard, and waits for the answer. */
  async save() {
    const answer = this.page.waitForResponse((res) => res.request().method() === 'PUT');
    await this.press('ControlOrMeta+s');
    return (await answer).status();
  }

  async switchTo(title) {
    await this.page.locator('#post-switcher-btn').click();
    await this.page
      .locator('.post-switcher-item')
      .filter({ has: this.page.locator('.post-switcher-title', { hasText: title }) })
      .click();
  }
}
