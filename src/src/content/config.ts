import { defineCollection, z } from 'astro:content';

const blog = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.date(),
    updatedDate: z.date().optional(),
    heroImage: z.string().optional(),
    draft: z.boolean().default(false),
    unlisted: z.boolean().default(false),
    section: z.enum(['posts', 'asides']).default('posts'),
  }),
});

export const collections = { blog };
