import { createHash } from 'node:crypto';
import matter from 'gray-matter';

const HEAD_RE = /^---[ \t]*\n((?:.*\n)*?)---[ \t]*(?:\n|$)(?:[ \t]*\n)*/;

/** The text without a byte order mark and with `\n` line ends, and how to put both back. */
function normalize(raw) {
  const mark = raw.startsWith('\ufeff') ? '\ufeff' : '';
  const crlf = raw.split('\r\n').length > raw.split('\n').length / 2;
  return {
    text: raw.slice(mark.length).replace(/\r\n/g, '\n'),
    restore: (text) => mark + (crlf ? text.replace(/\n/g, '\r\n') : text),
  };
}

export function formatDateYmd(value) {
  if (!value) return '';
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return value.toISOString().slice(0, 10);
  }
  const str = String(value).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(str);
  return Number.isNaN(parsed.valueOf()) ? '' : parsed.toISOString().slice(0, 10);
}

/** The options turn off its cache, which returns no error for text that failed before. */
const readYaml = (text) => matter(text, {}).data ?? {};

const quoted = (value) => JSON.stringify(String(value ?? ''));

/** The frontmatter keys the editor manages, and how each is written. `null` leaves the key out. */
const FIELDS = {
  title: (value) => quoted(value || 'Untitled'),
  description: quoted,
  pubDate: (value) => formatDateYmd(value) || formatDateYmd(new Date()),
  updatedDate: (value) => formatDateYmd(value) || null,
  heroImage: (value) => (String(value ?? '').trim() ? quoted(String(value).trim()) : null),
  draft: (value) => (value === true ? 'true' : null),
  unlisted: (value) => (value === true ? 'true' : null),
};

function readFields(data, slug) {
  return {
    title: typeof data.title === 'string' ? data.title : slug,
    description: typeof data.description === 'string' ? data.description : '',
    pubDate: formatDateYmd(data.pubDate) || formatDateYmd(new Date()),
    updatedDate: formatDateYmd(data.updatedDate),
    heroImage: typeof data.heroImage === 'string' ? data.heroImage : '',
    draft: Boolean(data.draft),
    unlisted: Boolean(data.unlisted),
  };
}

/** What a post list shows for a post whose frontmatter is not valid. */
export const unreadableFields = (slug) => readFields({}, slug);

export function parsePost(raw, slug) {
  const { text } = normalize(raw);
  const head = HEAD_RE.exec(text)?.[0] ?? '';
  return {
    frontmatter: readFields(readYaml(text), slug),
    body: text.slice(head.length),
    version: createHash('sha1').update(raw).digest('hex'),
  };
}

function withTrailingNewline(body) {
  return body === '' || body.endsWith('\n') ? body : `${body}\n`;
}

export function createPost(frontmatter, body) {
  const lines = Object.entries(FIELDS)
    .map(([key, write]) => [key, write(frontmatter[key])])
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}: ${value}`);
  return ['---', ...lines, '---', ''].join('\n') + withTrailingNewline(body);
}

/** Write new content into an existing file. Frontmatter lines that did not change keep their text. */
export function updatePost(raw, slug, frontmatter, body) {
  const { text, restore } = normalize(raw);
  const head = HEAD_RE.exec(text);
  if (!head) return restore(createPost(frontmatter, body));

  const before = readFields(readYaml(text), slug);
  let yaml = head[1];
  const indent = /^ *(?=["'\w])/m.exec(yaml)?.[0] ?? '';
  for (const [key, write] of Object.entries(FIELDS)) {
    if (write(before[key]) === write(frontmatter[key])) continue;
    const value = write(frontmatter[key]);
    const line = value === null ? '' : `${indent}${key}: ${value}\n`;
    // A value can go on over indented lines.
    const entry = new RegExp(`^${indent}(["']?)${key}\\1[ \\t]*:.*(?:\\n(?:${indent}[ \\t]+.*|(?=\\n)))*(?:\\n|$)`, 'm');
    yaml = entry.test(yaml) ? yaml.replace(entry, () => line) : `${yaml}${line}`;
  }
  const start = text.indexOf('\n') + 1;
  const tail = head[0].slice(start + head[1].length);
  const gap = body && !tail.endsWith('\n') ? '\n\n' : '';
  const saved = `${text.slice(0, start)}${yaml}${tail}${gap}${withTrailingNewline(body)}`;

  const after = readFields(readYaml(saved), slug);
  if (Object.entries(FIELDS).some(([key, write]) => write(after[key]) !== write(frontmatter[key]))) {
    throw new Error('The frontmatter of this post has a form that the editor cannot change');
  }
  return restore(saved);
}
