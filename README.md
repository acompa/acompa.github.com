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

### Read a post over Tailscale

Connect both devices to the same tailnet. The host needs Tailscale Serve with HTTPS enabled and either the macOS Tailscale app or the `tailscale` CLI on its path. Only share with trusted devices. Anyone allowed to reach this port can see drafts, unlisted posts and the project source that Vite serves.

From the checkout containing the post, run the following in `src`.

```sh
npm run dev:tailscale
```

Open the HTTPS address printed by Serve on the other device. Append `/editor` to pick a post or `/posts/<slug>/` to read it directly. The picker also accepts `/editor?slug=<slug>`. Select **Open** to read without the picker. Changes on disk refresh through Astro.

Astro stays on loopback. Serve forwards the machine's exact MagicDNS name on port 8443 over the tailnet. If that port is busy, choose another with `npm run dev:tailscale -- 8444`. Press Ctrl+C to stop the server and remove its temporary route. Keep Funnel off and avoid wildcard host bindings.

This server has no editor write API. For edits, run `npm run dev` locally. The local editor requires a loopback connection and a matching browser origin to write.

## Writing a new post

### In-place editor (local dev only)

Start the dev server (`cd src && npm run dev`) and visit [http://localhost:4321/editor](http://localhost:4321/editor) (also linked as **Editor** in the local dev navbar):

- Edit the post as it looks on the site. Markdown turns into styled text as you type it: backticks, `**bold**`, `[text](url)`, `## `, `- `, `> `, code fences, tables, images, URLs, `[^1]`, `$...$` and `$$` + space. Type `/` for a menu of blocks. Pasted or dropped images go to `src/public/images/`.
- Edits save to the file about a second after you stop typing. Only the blocks you changed are rewritten; a list or a table counts as one block. An edit inside a component whose text is indented also removes that indentation.
- HTML around Markdown in a `.md` post, such as a prompt excerpt, is shown as it looks on the site. Its text is editable, and the HTML can be changed or removed in **Source**.
- `.mdx` posts show their components in place. Text inside a component is editable; the component itself, its attributes and the imports are not. Use **Source** to change or remove those.
- If the file changed on disk since you opened it, the editor asks which version to keep.
- Toggle **Draft / Published** (`draft: true`) and **Unlisted** (`unlisted: true`) in frontmatter, switch between **Live** and **Source**, or open the built page next to the editor with **Split**.
- The editor integration is only mounted during `astro dev` and is completely omitted from production builds.

#### Tests

```
cd src
npm test
npx playwright install chromium-headless-shell # once
npm run test:browser
```

`npm test` checks post handling and request permissions. `npm run test:browser` edits posts in a real browser on a temporary copy of the site and simulates Serve for the read-only picker. Neither test needs Tailscale.

After `npm install`, a pre-commit hook runs `npm test` on each `git commit`. It also runs the browser tests when the commit changes more of `src` than posts and images. `git commit --no-verify` skips the hook once.

### Manual Markdown & MDX

You can also add or edit `.md` or `.mdx` files directly in `src/src/content/blog/` with YAML frontmatter:

```markdown
---
title: "Post title"
description: "A short summary for RSS and meta tags."
pubDate: 2026-02-22
draft: true # optional; drafts render in `npm run dev` and are excluded from `npm run build` and RSS
unlisted: true # optional; built in production at /posts/{slug}/ with noindex, excluded from home, /posts, and RSS
---

Post content here.
```

Posts render at `/posts/{slug}/` where the slug is the filename without `.md` or `.mdx`.

For interactive or component-backed posts, use the `.mdx` extension and import Astro components after the frontmatter:

```mdx
---
title: "Interactive Post"
description: "A post that embeds an Astro component."
pubDate: 2026-02-22
---

import SocialLinks from '../../components/SocialLinks.astro';

Regular Markdown, LaTeX, and code blocks work as usual:

<SocialLinks />
```

LaTeX is supported in both `.md` and `.mdx` posts via remark-math and rehype-katex: use `$...$` for inline math and `$$...$$` for display math.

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
    content/blog/   # Markdown and MDX blog posts
    layouts/        # BaseLayout.astro
    pages/          # index, /posts, /posts/[slug], rss.xml
  public/
    images/         # Local post images
    styles/         # global.css
  astro.config.mjs  # Site config, redirects, markdown plugins
  package.json
```
