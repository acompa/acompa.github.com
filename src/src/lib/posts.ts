import { getCollection, type CollectionEntry } from 'astro:content';

export type BlogEntry = CollectionEntry<'blog'>;

function sortNewestFirst(posts: BlogEntry[]): BlogEntry[] {
  return posts.sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
  );
}

/**
 * Returns blog posts visible in the current environment:
 * includes drafts during `astro dev`, excludes drafts during `astro build`.
 */
export async function getVisibleBlogPosts(): Promise<BlogEntry[]> {
  const posts = await getCollection('blog', ({ data }) =>
    import.meta.env.DEV ? true : !data.draft,
  );
  return sortNewestFirst(posts);
}

/**
 * Always excludes drafts (used for feeds like RSS).
 */
export async function getPublishedBlogPosts(): Promise<BlogEntry[]> {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  return sortNewestFirst(posts);
}
