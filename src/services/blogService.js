const Blog = require('../models/Blog');
const { BlogCategory, ensureDefaultCategories } = require('../models/BlogCategory');
const {
  SITE_ORIGIN,
  escapeRegex,
  slugifyTitle,
  analyzeContentMetrics,
  sanitizeBlogHtml,
  buildPublicPublishedQuery,
  serializePublicCard,
  serializePublicDetail,
} = require('../utils/blogHelpers');

/**
 * Promote any scheduled articles whose scheduledAt timestamp has passed.
 * Called transparently before public/sitemap queries for reliable server-side publication.
 */
async function syncDueScheduledBlogs() {
  const now = new Date();
  await Blog.updateMany(
    { status: 'scheduled', scheduledAt: { $ne: null, $lte: now } },
    [
      {
        $set: {
          status: 'published',
          publishedAt: { $ifNull: ['$publishedAt', '$scheduledAt'] },
        },
      },
    ],
    { updatePipeline: true }
  ).catch(() => {});
}

/**
 * Ensure unique slug across documents (appending -2, -3... if auto-generated collision,
 * or throwing 409 if an admin explicitly submitted a conflicting slug).
 */
async function resolveUniqueSlug(candidateSlug, { excludeId = null, strict = false } = {}) {
  const base = slugifyTitle(candidateSlug);
  const query = { slug: base, ...(excludeId ? { _id: { $ne: excludeId } } : {}) };
  const conflict = await Blog.findOne(query).select('_id').lean();
  if (!conflict) return base;

  if (strict) {
    const err = new Error(`Slug "${base}" is already in use by another article.`);
    err.status = 409;
    throw err;
  }

  let suffix = 2;
  while (suffix < 100) {
    const attempt = `${base}-${suffix}`;
    const exists = await Blog.findOne({
      slug: attempt,
      ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    })
      .select('_id')
      .lean();
    if (!exists) return attempt;
    suffix += 1;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function listPublicBlogs({
  page = 1,
  limit = 9,
  category = '',
  language = '',
  search = '',
  excludeSlug = '',
} = {}) {
  await syncDueScheduledBlogs();
  const now = new Date();

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(limit, 10) || 9));

  const andClauses = [buildPublicPublishedQuery(now)];

  if (category && category !== 'all' && category !== 'hindi') {
    andClauses.push({ category: category.trim().toLowerCase() });
  }
  if (language === 'hi' || language === 'en') {
    andClauses.push({ language });
  } else if (category === 'hindi') {
    andClauses.push({ language: 'hi' });
  }
  if (excludeSlug) {
    andClauses.push({ slug: { $ne: excludeSlug.trim().toLowerCase() } });
  }
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    andClauses.push({
      $or: [
        { title: rx },
        { excerpt: rx },
        { tags: rx },
        { category: rx },
      ],
    });
  }

  const filter = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

  const [totalArticles, docs] = await Promise.all([
    Blog.countDocuments(filter),
    Blog.find(filter)
      .sort({ publishedAt: -1, createdAt: -1 })
      .skip((pageNum - 1) * pageSize)
      .limit(pageSize)
      .select('-content -createdBy -updatedBy -faqItems')
      .lean(),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalArticles / pageSize));
  return {
    blogs: docs.map(serializePublicCard),
    pagination: {
      currentPage: pageNum,
      totalPages,
      totalArticles,
      limit: pageSize,
    },
  };
}

async function getFeaturedPublicBlog() {
  await syncDueScheduledBlogs();
  const now = new Date();
  const baseFilter = buildPublicPublishedQuery(now);

  let doc = await Blog.findOne({ $and: [baseFilter, { isFeatured: true }] })
    .sort({ publishedAt: -1, createdAt: -1 })
    .select('-content -createdBy -updatedBy -faqItems')
    .lean();

  if (!doc) {
    doc = await Blog.findOne(baseFilter)
      .sort({ publishedAt: -1, createdAt: -1 })
      .select('-content -createdBy -updatedBy -faqItems')
      .lean();
  }

  return doc ? serializePublicCard(doc) : null;
}

async function listPublicCategories() {
  await ensureDefaultCategories();
  return BlogCategory.find().sort({ sortOrder: 1, name: 1 }).lean();
}

async function getPublicBlogBySlug(rawSlug) {
  await syncDueScheduledBlogs();
  const cleanSlug = String(rawSlug || '').trim().toLowerCase();
  if (!cleanSlug) return { found: false };

  const baseFilter = buildPublicPublishedQuery(new Date());

  const doc = await Blog.findOne({ $and: [baseFilter, { slug: cleanSlug }] })
    .select('-createdBy -updatedBy')
    .populate({
      path: 'relatedPosts',
      match: baseFilter,
      select: 'title slug excerpt category language coverImage imageAlt author readingTime publishedAt',
    })
    .lean();

  if (!doc) {
    // Check previousSlugs for 301 canonical redirect support
    const moved = await Blog.findOne({ $and: [baseFilter, { previousSlugs: cleanSlug }] })
      .select('slug')
      .lean();
    if (moved) {
      return { found: false, redirectTo: moved.slug };
    }
    return { found: false };
  }

  const currentPubDate = doc.publishedAt || doc.createdAt;
  const [prevDoc, nextDoc] = await Promise.all([
    Blog.findOne({
      $and: [baseFilter, { slug: { $ne: doc.slug }, publishedAt: { $lt: currentPubDate } }],
    })
      .sort({ publishedAt: -1 })
      .select('title slug category')
      .lean(),
    Blog.findOne({
      $and: [baseFilter, { slug: { $ne: doc.slug }, publishedAt: { $gt: currentPubDate } }],
    })
      .sort({ publishedAt: 1 })
      .select('title slug category')
      .lean(),
  ]);

  return {
    found: true,
    blog: serializePublicDetail(doc),
    navigation: {
      previous: prevDoc ? { title: prevDoc.title, slug: prevDoc.slug, category: prevDoc.category } : null,
      next: nextDoc ? { title: nextDoc.title, slug: nextDoc.slug, category: nextDoc.category } : null,
    },
  };
}

async function getRelatedPublicBlogs(rawSlug, limit = 3) {
  await syncDueScheduledBlogs();
  const cleanSlug = String(rawSlug || '').trim().toLowerCase();
  const baseFilter = buildPublicPublishedQuery(new Date());

  const current = await Blog.findOne({ $and: [baseFilter, { slug: cleanSlug }] })
    .populate({
      path: 'relatedPosts',
      match: baseFilter,
      select: '-content -createdBy -updatedBy -faqItems',
    })
    .lean();

  if (!current) return [];

  const pinned = Array.isArray(current.relatedPosts) ? current.relatedPosts.filter(Boolean) : [];
  const usedIds = new Set([String(current._id), ...pinned.map((p) => String(p._id))]);

  const remaining = Math.max(0, limit - pinned.length);
  let fallback = [];
  if (remaining > 0) {
    fallback = await Blog.find({
      $and: [
        baseFilter,
        { _id: { $nin: Array.from(usedIds) } },
        {
          $or: [
            { category: current.category },
            ...(current.tags?.length ? [{ tags: { $in: current.tags } }] : []),
          ],
        },
      ],
    })
      .sort({ publishedAt: -1 })
      .limit(remaining)
      .select('-content -createdBy -updatedBy -faqItems')
      .lean();
  }

  return [...pinned, ...fallback].slice(0, limit).map(serializePublicCard);
}

// ── Admin Services ────────────────────────────────────────────────────────────

async function listAdminBlogs({
  page = 1,
  limit = 20,
  status = 'all',
  category = 'all',
  language = 'all',
  search = '',
} = {}) {
  await syncDueScheduledBlogs();

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

  const query = {};
  if (status && status !== 'all') query.status = status;
  if (category && category !== 'all') query.category = category.trim().toLowerCase();
  if (language && language !== 'all') query.language = language;
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [{ title: rx }, { slug: rx }, { excerpt: rx }, { tags: rx }];
  }

  const [blogs, filteredTotal, total, published, draft, scheduled, archived, featured] = await Promise.all([
    Blog.find(query)
      .sort({ updatedAt: -1, createdAt: -1 })
      .skip((pageNum - 1) * pageSize)
      .limit(pageSize)
      .select('-content')
      .lean(),
    Blog.countDocuments(query),
    Blog.countDocuments(),
    Blog.countDocuments({ status: 'published' }),
    Blog.countDocuments({ status: 'draft' }),
    Blog.countDocuments({ status: 'scheduled' }),
    Blog.countDocuments({ status: 'archived' }),
    Blog.countDocuments({ isFeatured: true, status: 'published' }),
  ]);

  return {
    blogs,
    pagination: {
      currentPage: pageNum,
      totalPages: Math.max(1, Math.ceil(filteredTotal / pageSize)),
      total: filteredTotal,
      limit: pageSize,
    },
    stats: {
      total,
      published,
      draft,
      scheduled,
      archived,
      featured,
    },
  };
}

async function getAdminBlogById(id) {
  await syncDueScheduledBlogs();
  return Blog.findById(id).lean();
}

async function createAdminBlog(data, userId) {
  const sanitizedContent = sanitizeBlogHtml(data.content);
  const { wordCount, readingTime } = analyzeContentMetrics(sanitizedContent);
  const uniqueSlug = await resolveUniqueSlug(data.slug || data.title, {
    strict: Boolean(data.slug),
  });

  if (data.isFeatured) {
    await Blog.updateMany({ isFeatured: true }, { $set: { isFeatured: false } });
  }

  let publishedAt = data.publishedAt || null;
  if (data.status === 'published' && !publishedAt) {
    publishedAt = new Date();
  }

  const blog = await Blog.create({
    ...data,
    slug: uniqueSlug,
    content: sanitizedContent,
    wordCount,
    readingTime,
    publishedAt,
    canonicalUrl: data.canonicalUrl || `${SITE_ORIGIN}/blog/${uniqueSlug}`,
    ogImage: data.ogImage || data.coverImage || '',
    createdBy: userId || null,
    updatedBy: userId || null,
  });

  return blog.toObject();
}

async function updateAdminBlog(id, data, userId) {
  const existing = await Blog.findById(id);
  if (!existing) {
    const err = new Error('Article not found');
    err.status = 404;
    throw err;
  }

  const updates = { ...data, updatedBy: userId || null };

  if (data.slug && data.slug !== existing.slug) {
    const resolvedSlug = await resolveUniqueSlug(data.slug, { excludeId: id, strict: true });
    updates.slug = resolvedSlug;
    if (!existing.previousSlugs.includes(existing.slug)) {
      updates.previousSlugs = [...existing.previousSlugs, existing.slug];
    }
    if (!data.canonicalUrl || existing.canonicalUrl === `${SITE_ORIGIN}/blog/${existing.slug}`) {
      updates.canonicalUrl = `${SITE_ORIGIN}/blog/${resolvedSlug}`;
    }
  }

  if (data.content !== undefined) {
    updates.content = sanitizeBlogHtml(data.content);
    const metrics = analyzeContentMetrics(updates.content);
    updates.wordCount = metrics.wordCount;
    updates.readingTime = metrics.readingTime;
  }

  if (updates.status === 'published' && !existing.publishedAt && !updates.publishedAt) {
    updates.publishedAt = new Date();
  }

  if (updates.isFeatured === true) {
    await Blog.updateMany({ _id: { $ne: id }, isFeatured: true }, { $set: { isFeatured: false } });
  }

  const updated = await Blog.findByIdAndUpdate(id, { $set: updates }, { returnDocument: 'after', runValidators: true }).lean();
  return updated;
}

async function setAdminBlogStatus(id, targetStatus, userId) {
  const blog = await Blog.findById(id);
  if (!blog) {
    const err = new Error('Article not found');
    err.status = 404;
    throw err;
  }

  blog.status = targetStatus;
  if (targetStatus === 'published' && !blog.publishedAt) {
    blog.publishedAt = new Date();
  }
  if (targetStatus !== 'scheduled') {
    blog.scheduledAt = null;
  }
  blog.updatedBy = userId || null;
  await blog.save();
  return blog.toObject();
}

async function toggleAdminBlogFeature(id, userId) {
  const blog = await Blog.findById(id);
  if (!blog) {
    const err = new Error('Article not found');
    err.status = 404;
    throw err;
  }
  const nextFeatured = !blog.isFeatured;
  if (nextFeatured) {
    await Blog.updateMany({ _id: { $ne: id }, isFeatured: true }, { $set: { isFeatured: false } });
  }
  blog.isFeatured = nextFeatured;
  blog.updatedBy = userId || null;
  await blog.save();
  return blog.toObject();
}

async function duplicateAdminBlog(id, userId) {
  const src = await Blog.findById(id).lean();
  if (!src) {
    const err = new Error('Article not found');
    err.status = 404;
    throw err;
  }
  const copySlug = await resolveUniqueSlug(`${src.slug}-copy`);
  const copy = await Blog.create({
    title: `${src.title} (Copy)`,
    slug: copySlug,
    excerpt: src.excerpt,
    content: src.content,
    category: src.category,
    tags: src.tags || [],
    language: src.language || 'en',
    coverImage: src.coverImage || '',
    coverImagePublicId: '',
    imageAlt: src.imageAlt || '',
    author: src.author,
    status: 'draft',
    isFeatured: false,
    publishedAt: null,
    scheduledAt: null,
    readingTime: src.readingTime,
    wordCount: src.wordCount,
    metaTitle: src.metaTitle || '',
    metaDescription: src.metaDescription || '',
    canonicalUrl: `${SITE_ORIGIN}/blog/${copySlug}`,
    ogImage: src.ogImage || '',
    faqItems: src.faqItems || [],
    relatedPosts: src.relatedPosts || [],
    createdBy: userId || null,
    updatedBy: userId || null,
  });
  return copy.toObject();
}

async function deleteAdminBlog(id) {
  const deleted = await Blog.findByIdAndDelete(id).lean();
  if (!deleted) {
    const err = new Error('Article not found');
    err.status = 404;
    throw err;
  }
  return deleted;
}

module.exports = {
  listPublicBlogs,
  getFeaturedPublicBlog,
  listPublicCategories,
  getPublicBlogBySlug,
  getRelatedPublicBlogs,
  listAdminBlogs,
  getAdminBlogById,
  createAdminBlog,
  updateAdminBlog,
  setAdminBlogStatus,
  toggleAdminBlogFeature,
  duplicateAdminBlog,
  deleteAdminBlog,
};
