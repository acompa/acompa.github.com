import { getCollection, type CollectionEntry } from 'astro:content';

export type BlogEntry = CollectionEntry<'blog'>;
export type Section = BlogEntry['data']['section'];

function sortNewestFirst(posts: BlogEntry[]): BlogEntry[] {
  return posts.sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
  );
}

/**
 * Returns blog posts that should have pages built in the current environment:
 * includes drafts during `astro dev`, excludes drafts during `astro build`.
 * Includes unlisted posts so they remain reachable at `/posts/{slug}/`.
 */
export async function getVisibleBlogPosts(): Promise<BlogEntry[]> {
  const posts = await getCollection('blog', ({ data }) =>
    import.meta.env.DEV ? true : !data.draft,
  );
  return sortNewestFirst(posts);
}

/**
 * Returns the posts a section lists (`posts` on the home page and `/posts`,
 * `asides` on `/asides`): excludes unlisted posts, and excludes drafts during
 * `astro build`.
 */
export async function getListedBlogPosts(section: Section): Promise<BlogEntry[]> {
  const posts = await getCollection('blog', ({ data }) =>
    data.section === section && (import.meta.env.DEV ? true : !data.draft) && !data.unlisted,
  );
  return sortNewestFirst(posts);
}

/**
 * Returns the `posts` section for feeds like RSS: always excludes drafts and
 * unlisted posts.
 */
export async function getPublishedBlogPosts(): Promise<BlogEntry[]> {
  const posts = await getCollection('blog', ({ data }) =>
    data.section === 'posts' && !data.draft && !data.unlisted,
  );
  return sortNewestFirst(posts);
}
