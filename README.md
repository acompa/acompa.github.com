# acompa.net

Personal blog built with [Astro](https://astro.build/) and deployed to GitHub Pages.

## Setup

```
git clone git@github.com:acompa/acompa.github.com.git
cd acompa.github.com/src
npm install
```

## Local development

```
cd src
npm run dev
```

Visit [http://localhost:4321](http://localhost:4321).

## Writing a new post

### Browser WYSIWYG editor (local dev only)

Start the dev server (`cd src && npm run dev`) and visit [http://localhost:4321/editor](http://localhost:4321/editor) (also linked as **Editor** in the local dev navbar):

- Draft posts in a rich-text Markdown editor with live inline (`$...$`) and block (`$$` + space) KaTeX rendering and image paste/drop uploads to `src/public/images/`.
- Review the rendered post live side-by-side in an embedded preview of `/posts/{slug}/`.
- Toggle **Draft / Published** to control `draft: true` in frontmatter, or switch between **WYSIWYG** and raw **Markdown**.
- The editor integration is only mounted during `astro dev` and is completely omitted from production builds.

### Manual Markdown

You can also add or edit Markdown files directly in `src/src/content/blog/` with YAML frontmatter:

```markdown
---
title: "Post title"
description: "A short summary for RSS and meta tags."
pubDate: 2026-02-22
draft: true # optional; drafts render in `npm run dev` and are excluded from `npm run build` and RSS
---

Post content here.
```

Posts render at `/posts/{slug}/` where the slug is the filename without `.md`.

LaTeX is supported via remark-math and rehype-katex: use `$...$` for inline math and `$$...$$` for display math.

## Building

```
cd src
npm run build
```

Output goes to `src/dist/`.

## Deploying

Pushes to `main` automatically deploy to production via GitHub Actions. There is also a `staging` branch/environment. To trigger a deploy manually:

```
cd src
npm run deploy:prod    # or deploy:staging
```

## Project structure

```
src/
  src/
    content/blog/   # Markdown blog posts
    layouts/        # BaseLayout.astro
    pages/          # index, /posts, /posts/[slug], rss.xml
  public/
    images/         # Local post images
    styles/         # global.css
  astro.config.mjs  # Site config, redirects, markdown plugins
  package.json
```
