import rss from '@astrojs/rss';
import { getPublishedBlogPosts } from '../lib/posts';

export async function GET() {
  const posts = await getPublishedBlogPosts();
  return rss({
    title: 'acompa blog',
    description: 'Notes and updates from acompa',
    site: 'https://acompa.net',
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      link: `/posts/${post.slug}/`,
    })),
  });
}
