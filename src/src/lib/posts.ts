import { getCollection, type CollectionEntry } from 'astro:content';

export type BlogEntry = CollectionEntry<'blog'>;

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
 * Returns blog posts shown in public listings (home page and `/posts` index):
 * excludes unlisted posts, and excludes drafts during `astro build`.
 */
export async function getListedBlogPosts(): Promise<BlogEntry[]> {
  const posts = await getCollection('blog', ({ data }) =>
    (import.meta.env.DEV ? true : !data.draft) && !data.unlisted,
  );
  return sortNewestFirst(posts);
}

/**
 * Always excludes drafts and unlisted posts (used for feeds like RSS).
 */
export async function getPublishedBlogPosts(): Promise<BlogEntry[]> {
  const posts = await getCollection('blog', ({ data }) => !data.draft && !data.unlisted);
  return sortNewestFirst(posts);
}
