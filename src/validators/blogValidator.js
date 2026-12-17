const { z } = require('zod');
const { slugifyTitle } = require('../utils/blogHelpers');

const faqItemSchema = z.object({
  question: z.string().trim().min(3, 'FAQ question must be at least 3 characters').max(300),
  answer: z.string().trim().min(3, 'FAQ answer must be at least 3 characters').max(2000),
});

const blogBaseFields = {
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(220),
  slug: z.string().trim().max(160),
  excerpt: z.string().trim().min(10, 'Short description must be at least 10 characters').max(500),
  content: z.string().trim().min(20, 'Article content is required'),
  category: z.string().trim().min(1).max(80),
  tags: z.array(z.string().trim().min(1).max(60)).max(20),
  language: z.enum(['en', 'hi']),
  coverImage: z.string().trim().max(500),
  coverImagePublicId: z.string().trim().max(300),
  imageAlt: z.string().trim().max(220),
  author: z.object({
    name: z.string().trim().max(120).optional().default('AGUAA Editorial Team'),
    role: z.string().trim().max(120).optional().default('Matrimonial & Family Guides'),
  }),
  status: z.enum(['draft', 'published', 'scheduled', 'archived']),
  isFeatured: z.boolean(),
  publishedAt: z.union([z.string(), z.date(), z.null()]),
  scheduledAt: z.union([z.string(), z.date(), z.null()]),
  metaTitle: z.string().trim().max(120),
  metaDescription: z.string().trim().max(320),
  canonicalUrl: z.string().trim().max(300),
  ogImage: z.string().trim().max(500),
  faqItems: z.array(faqItemSchema).max(20),
  relatedPosts: z.array(z.string()).max(10),
};

const blogCreateSchema = z.object({
  ...blogBaseFields,
  slug: blogBaseFields.slug.optional(),
  category: blogBaseFields.category.default('biodata-guides'),
  tags: blogBaseFields.tags.optional().default([]),
  language: blogBaseFields.language.default('en'),
  coverImage: blogBaseFields.coverImage.optional().default(''),
  coverImagePublicId: blogBaseFields.coverImagePublicId.optional().default(''),
  imageAlt: blogBaseFields.imageAlt.optional().default(''),
  author: blogBaseFields.author.optional(),
  status: blogBaseFields.status.optional().default('draft'),
  isFeatured: blogBaseFields.isFeatured.optional().default(false),
  publishedAt: blogBaseFields.publishedAt.optional(),
  scheduledAt: blogBaseFields.scheduledAt.optional(),
  metaTitle: blogBaseFields.metaTitle.optional().default(''),
  metaDescription: blogBaseFields.metaDescription.optional().default(''),
  canonicalUrl: blogBaseFields.canonicalUrl.optional().default(''),
  ogImage: blogBaseFields.ogImage.optional().default(''),
  faqItems: blogBaseFields.faqItems.optional().default([]),
  relatedPosts: blogBaseFields.relatedPosts.optional().default([]),
});

const blogUpdateSchema = z.object(blogBaseFields).partial();

function validateBlogInput(body, { partial = false } = {}) {
  const schema = partial ? blogUpdateSchema : blogCreateSchema;
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues?.[0];
    return {
      ok: false,
      message: firstIssue ? `${firstIssue.path.join('.') || 'field'}: ${firstIssue.message}` : 'Invalid article payload',
    };
  }

  const data = { ...parsed.data };
  if (data.slug !== undefined) {
    data.slug = slugifyTitle(data.slug || data.title || 'article');
  } else if (!partial && data.title) {
    data.slug = slugifyTitle(data.title);
  }

  if (data.category) {
    data.category = slugifyTitle(data.category, 'biodata-guides');
  }

  if (data.status === 'scheduled') {
    const schedDate = data.scheduledAt ? new Date(data.scheduledAt) : null;
    if (!schedDate || Number.isNaN(schedDate.getTime())) {
      return { ok: false, message: 'A valid scheduledAt date/time is required for scheduled articles.' };
    }
    data.scheduledAt = schedDate;
  }

  if (data.publishedAt) {
    const pub = new Date(data.publishedAt);
    data.publishedAt = Number.isNaN(pub.getTime()) ? null : pub;
  }

  return { ok: true, data };
}

module.exports = {
  validateBlogInput,
};
