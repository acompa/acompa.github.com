import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';

const SLUG_RE = /^[a-z0-9][a-z0-9._-]*$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const POST_EXT_RE = /\.mdx?$/;
const POST_EXTENSIONS = ['.md', '.mdx'];

function isValidSlug(slug) {
  return (
    typeof slug === 'string' &&
    slug.length > 0 &&
    slug.length <= 160 &&
    SLUG_RE.test(slug) &&
    !slug.includes('..') &&
    !/\.mdx?$/i.test(slug)
  );
}

function formatDateYmd(value) {
  if (!value) return '';
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return value.toISOString().slice(0, 10);
  }
  const str = String(value).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.valueOf())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

function yamlString(val) {
  return JSON.stringify(String(val ?? ''));
}

function serializePost(frontmatter, body) {
  const lines = ['---'];
  lines.push(`title: ${yamlString(frontmatter.title ?? 'Untitled')}`);
  lines.push(`description: ${yamlString(frontmatter.description ?? '')}`);

  const pubDate = formatDateYmd(frontmatter.pubDate) || formatDateYmd(new Date());
  lines.push(`pubDate: ${pubDate}`);

  const updatedDate = formatDateYmd(frontmatter.updatedDate);
  if (updatedDate) {
    lines.push(`updatedDate: ${updatedDate}`);
  }

  const heroImage = typeof frontmatter.heroImage === 'string' ? frontmatter.heroImage.trim() : '';
  if (heroImage) {
    lines.push(`heroImage: ${yamlString(heroImage)}`);
  }

  if (frontmatter.draft === true) {
    lines.push('draft: true');
  }

  if (frontmatter.unlisted === true) {
    lines.push('unlisted: true');
  }

  lines.push('---', '');

  const normalizedBody = String(body ?? '').replace(/\r\n/g, '\n');
  const trimmedLeading = normalizedBody.replace(/^\n+/, '');
  const withTrailingNewline = trimmedLeading.endsWith('\n') || trimmedLeading.length === 0
    ? trimmedLeading
    : `${trimmedLeading}\n`;

  return lines.join('\n') + withTrailingNewline;
}

function toAstroUrlSlug(fileSlug) {
  return String(fileSlug)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .replace(/^-+|-+$/g, '');
}

function parsePostFile(slug, ext, raw) {
  const parsed = matter(raw);
  const data = parsed.data ?? {};
  return {
    slug,
    ext,
    urlSlug: toAstroUrlSlug(slug),
    frontmatter: {
      title: typeof data.title === 'string' ? data.title : slug,
      description: typeof data.description === 'string' ? data.description : '',
      pubDate: formatDateYmd(data.pubDate) || formatDateYmd(new Date()),
      updatedDate: formatDateYmd(data.updatedDate),
      heroImage: typeof data.heroImage === 'string' ? data.heroImage : '',
      draft: Boolean(data.draft),
      unlisted: Boolean(data.unlisted),
    },
    body: parsed.content.replace(/^\r?\n/, ''),
  };
}

async function resolveExistingPost(blogDir, slug) {
  const matches = [];
  for (const ext of POST_EXTENSIONS) {
    const fullPath = safeResolveIn(blogDir, `${slug}${ext}`);
    try {
      await fs.access(fullPath);
      matches.push({ ext, fullPath });
    } catch {
      // Try next extension
    }
  }
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    return {
      conflict: true,
      files: matches.map((m) => path.basename(m.fullPath)),
    };
  }
  return { conflict: false, ext: matches[0].ext, fullPath: matches[0].fullPath };
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readBody(req, maxBytes = 15 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const buf = await readBody(req);
  if (buf.length === 0) return {};
  return JSON.parse(buf.toString('utf8'));
}

function safeResolveIn(dir, filename) {
  const resolvedDir = path.resolve(dir);
  const resolvedPath = path.resolve(resolvedDir, filename);
  if (!resolvedPath.startsWith(resolvedDir + path.sep)) {
    throw Object.assign(new Error('Invalid path'), { statusCode: 400 });
  }
  return resolvedPath;
}

function sanitizeImageFilename(rawName) {
  const base = path.basename(String(rawName || 'image.png'));
  const extMatch = base.match(IMAGE_EXT_RE);
  const ext = extMatch ? extMatch[0].toLowerCase() : '.png';
  const stem = base
    .slice(0, extMatch ? -extMatch[0].length : undefined)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'image';
  return `${stem}-${Date.now().toString(36)}${ext}`;
}

export function createEditorApiPlugin({ blogDir, imagesDir }) {
  return {
    name: 'acompa-dev-editor-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const urlObj = new URL(req.url || '/', 'http://localhost');
        const pathname = urlObj.pathname;

        if (!pathname.startsWith('/__editor/api/')) {
          return next();
        }

        try {
          // GET /__editor/api/posts — list all blog posts (published + drafts + unlisted)
          if (pathname === '/__editor/api/posts' && req.method === 'GET') {
            await fs.mkdir(blogDir, { recursive: true });
            const files = await fs.readdir(blogDir);
            const postFiles = files.filter((f) => POST_EXT_RE.test(f));

            const posts = await Promise.all(
              postFiles.map(async (file) => {
                const ext = path.extname(file).toLowerCase();
                const slug = file.slice(0, -ext.length);
                const fullPath = safeResolveIn(blogDir, file);
                const raw = await fs.readFile(fullPath, 'utf8');
                const parsed = parsePostFile(slug, ext, raw);
                return {
                  slug: parsed.slug,
                  ext: parsed.ext,
                  urlSlug: parsed.urlSlug,
                  ...parsed.frontmatter,
                };
              }),
            );

            posts.sort((a, b) => {
              const dateCmp = String(b.pubDate).localeCompare(String(a.pubDate));
              if (dateCmp !== 0) return dateCmp;
              return a.slug.localeCompare(b.slug);
            });

            return sendJson(res, 200, { posts });
          }

          // POST /__editor/api/posts — create a new post (typically draft)
          if (pathname === '/__editor/api/posts' && req.method === 'POST') {
            const payload = await readJson(req);
            const slug = String(payload.slug ?? '').trim();
            if (!isValidSlug(slug)) {
              return sendJson(res, 400, {
                error: 'Invalid slug. Use letters, numbers, hyphens, underscores, or dots (without a .md/.mdx extension).',
              });
            }

            await fs.mkdir(blogDir, { recursive: true });
            const existing = await resolveExistingPost(blogDir, slug);
            if (existing) {
              return sendJson(res, 409, { error: `A post with slug "${slug}" already exists.` });
            }

            const ext = payload.ext === '.mdx' ? '.mdx' : '.md';
            const targetPath = safeResolveIn(blogDir, `${slug}${ext}`);

            const frontmatter = {
              title: payload.frontmatter?.title || 'Untitled Draft',
              description: payload.frontmatter?.description || '',
              pubDate: formatDateYmd(payload.frontmatter?.pubDate) || formatDateYmd(new Date()),
              updatedDate: formatDateYmd(payload.frontmatter?.updatedDate),
              heroImage: payload.frontmatter?.heroImage || '',
              draft: payload.frontmatter?.draft !== undefined ? Boolean(payload.frontmatter.draft) : true,
              unlisted: Boolean(payload.frontmatter?.unlisted),
            };
            const body = typeof payload.body === 'string' ? payload.body : '';
            const content = serializePost(frontmatter, body);
            await fs.writeFile(targetPath, content, 'utf8');

            return sendJson(res, 201, {
              ok: true,
              slug,
              ext,
              urlSlug: toAstroUrlSlug(slug),
              frontmatter,
              body,
            });
          }

          // POST /__editor/api/upload — upload an image to public/images/
          if (pathname === '/__editor/api/upload' && req.method === 'POST') {
            const rawHeader = req.headers['x-filename'];
            const filename = sanitizeImageFilename(Array.isArray(rawHeader) ? rawHeader[0] : rawHeader);
            const buf = await readBody(req, 15 * 1024 * 1024);
            if (buf.length === 0) {
              return sendJson(res, 400, { error: 'Empty image upload.' });
            }

            await fs.mkdir(imagesDir, { recursive: true });
            const targetPath = safeResolveIn(imagesDir, filename);
            await fs.writeFile(targetPath, buf);
            return sendJson(res, 201, { ok: true, url: `/images/${filename}` });
          }

          // /__editor/api/posts/:slug
          const postMatch = pathname.match(/^\/__editor\/api\/posts\/([^/]+)$/);
          if (postMatch) {
            const slug = decodeURIComponent(postMatch[1]);
            if (!isValidSlug(slug)) {
              return sendJson(res, 400, { error: 'Invalid slug.' });
            }

            const existing = await resolveExistingPost(blogDir, slug);

            if (existing?.conflict) {
              return sendJson(res, 409, {
                error: `Multiple files match slug "${slug}" (${existing.files.join(', ')}). Remove the duplicate on disk.`,
              });
            }

            if (req.method === 'GET') {
              if (!existing) {
                return sendJson(res, 404, { error: `Post "${slug}" not found.` });
              }
              const raw = await fs.readFile(existing.fullPath, 'utf8');
              return sendJson(res, 200, parsePostFile(slug, existing.ext, raw));
            }

            if (req.method === 'PUT') {
              if (!existing) {
                return sendJson(res, 404, { error: `Post "${slug}" not found.` });
              }

              const payload = await readJson(req);
              const nextSlug = payload.newSlug ? String(payload.newSlug).trim() : slug;
              if (!isValidSlug(nextSlug)) {
                return sendJson(res, 400, {
                  error: 'Invalid slug. Use letters, numbers, hyphens, underscores, or dots (without a .md/.mdx extension).',
                });
              }

              if (nextSlug !== slug) {
                const collision = await resolveExistingPost(blogDir, nextSlug);
                if (collision) {
                  return sendJson(res, 409, { error: `A post with slug "${nextSlug}" already exists.` });
                }
              }

              const targetPath = safeResolveIn(blogDir, `${nextSlug}${existing.ext}`);

              const frontmatter = {
                title: payload.frontmatter?.title ?? 'Untitled',
                description: payload.frontmatter?.description ?? '',
                pubDate: formatDateYmd(payload.frontmatter?.pubDate) || formatDateYmd(new Date()),
                updatedDate: formatDateYmd(payload.frontmatter?.updatedDate),
                heroImage: payload.frontmatter?.heroImage ?? '',
                draft: Boolean(payload.frontmatter?.draft),
                unlisted: Boolean(payload.frontmatter?.unlisted),
              };
              const body = typeof payload.body === 'string' ? payload.body : '';
              const content = serializePost(frontmatter, body);

              await fs.writeFile(targetPath, content, 'utf8');
              if (nextSlug !== slug) {
                try {
                  await fs.unlink(existing.fullPath);
                } catch (err) {
                  if (err?.code !== 'ENOENT') throw err;
                }
              }

              return sendJson(res, 200, {
                ok: true,
                slug: nextSlug,
                ext: existing.ext,
                urlSlug: toAstroUrlSlug(nextSlug),
                frontmatter,
              });
            }

            if (req.method === 'DELETE') {
              if (!existing) {
                return sendJson(res, 404, { error: `Post "${slug}" not found.` });
              }
              await fs.unlink(existing.fullPath);
              return sendJson(res, 200, { ok: true, slug });
            }
          }

          return sendJson(res, 404, { error: 'Unknown editor API endpoint.' });
        } catch (err) {
          const status = err?.statusCode || 500;
          return sendJson(res, status, { error: err?.message || 'Internal editor error' });
        }
      });
    },
  };
}
