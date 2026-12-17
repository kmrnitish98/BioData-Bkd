const SITE_ORIGIN = 'https://myaguaa.in';

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Generate an SEO-safe lowercase URL slug from any English/Hindi title or manual slug.
 */
function slugifyTitle(input, fallbackPrefix = 'article') {
  const raw = String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);

  if (raw) return raw;
  return `${fallbackPrefix}-${Date.now().toString(36)}`;
}

/**
 * Compute Unicode-aware word count and estimated reading time (~190 wpm).
 */
function analyzeContentMetrics(html = '') {
  const plain = String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = plain ? plain.match(/[\p{L}\p{N}]+/gu) || [] : [];
  const wordCount = words.length;
  const readingTime = Math.max(1, Math.ceil(wordCount / 190));
  return { wordCount, readingTime };
}

/**
 * Strict allowlist HTML sanitizer preventing XSS, embedded scripts/frames,
 * dangerous URIs, and inline JS handlers while preserving editorial markup.
 */
const ALLOWED_TAGS = new Set([
  'h2', 'h3', 'h4', 'p', 'br', 'hr',
  'strong', 'b', 'em', 'i', 'u', 's',
  'blockquote', 'ul', 'ol', 'li',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'figure', 'figcaption', 'img', 'a', 'div', 'span',
]);

const STRIP_BLOCK_TAGS = /<(script|style|iframe|object|embed|form|input|textarea|button|select|meta|link|base)[^>]*>[\s\S]*?<\/\1>/gi;
const STRIP_VOID_DANGER = /<(script|style|iframe|object|embed|form|input|meta|link|base)[^>]*\/?>/gi;

function isSafeHref(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function isSafeImgSrc(src) {
  const trimmed = String(src || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeBlogHtml(rawHtml = '') {
  let cleaned = String(rawHtml || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(STRIP_BLOCK_TAGS, '')
    .replace(STRIP_VOID_DANGER, '');

  // Strip or sanitize attributes on remaining tags
  cleaned = cleaned.replace(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g, (full, slash, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (slash === '/') return `</${tag}>`;

    // Strip all event handlers and style expressions
    const attrs = String(rawAttrs || '');
    if (tag === 'a') {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const href = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
      if (!isSafeHref(href)) return '<a>';
      const isExternal = /^https?:\/\//i.test(href) && !href.startsWith(SITE_ORIGIN);
      const targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${href.replace(/"/g, '&quot;')}"${targetAttr}>`;
    }

    if (tag === 'img') {
      const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const src = srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? '') : '';
      if (!isSafeImgSrc(src)) return '';
      const alt = (altMatch ? (altMatch[1] ?? altMatch[2] ?? '') : '').replace(/"/g, '&quot;');
      return `<img src="${src.replace(/"/g, '&quot;')}" alt="${alt}" loading="lazy" decoding="async">`;
    }

    if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const idMatch = attrs.match(/\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const id = idMatch ? (idMatch[1] ?? idMatch[2] ?? '').replace(/[^a-zA-Z0-9_-]/g, '') : '';
      return id ? `<${tag} id="${id}">` : `<${tag}>`;
    }

    if (tag === 'div' || tag === 'span' || tag === 'blockquote' || tag === 'figure' || tag === 'table') {
      const classMatch = attrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const cls = classMatch ? (classMatch[1] ?? classMatch[2] ?? '').replace(/[^a-zA-Z0-9 _-]/g, '') : '';
      return cls ? `<${tag} class="${cls}">` : `<${tag}>`;
    }

    return `<${tag}>`;
  });

  return cleaned.trim();
}

/**
 * Mongo filter selecting only articles visible publicly right now.
 */
function buildPublicPublishedQuery(now = new Date()) {
  return {
    $or: [
      {
        status: 'published',
        $or: [{ publishedAt: { $lte: now } }, { publishedAt: null }],
      },
      {
        status: 'scheduled',
        scheduledAt: { $ne: null, $lte: now },
      },
    ],
  };
}

/**
 * Strip admin/user internals from public article responses.
 */
function serializePublicCard(doc) {
  return {
    _id: doc._id,
    title: doc.title,
    slug: doc.slug,
    excerpt: doc.excerpt,
    category: doc.category,
    tags: Array.isArray(doc.tags) ? doc.tags : [],
    language: doc.language || 'en',
    coverImage: doc.coverImage || '',
    imageAlt: doc.imageAlt || doc.title,
    author: {
      name: doc.author?.name || 'AGUAA Editorial Team',
      role: doc.author?.role || 'Matrimonial & Family Guides',
    },
    isFeatured: Boolean(doc.isFeatured),
    publishedAt: doc.publishedAt || doc.scheduledAt || doc.createdAt,
    updatedAt: doc.updatedAt,
    readingTime: doc.readingTime || 4,
    wordCount: doc.wordCount || 0,
  };
}

function serializePublicDetail(doc) {
  return {
    ...serializePublicCard(doc),
    content: doc.content || '',
    metaTitle: doc.metaTitle || doc.title,
    metaDescription: doc.metaDescription || doc.excerpt,
    canonicalUrl: doc.canonicalUrl || `${SITE_ORIGIN}/blog/${doc.slug}`,
    ogImage: doc.ogImage || doc.coverImage || `${SITE_ORIGIN}/og-banner.jpg`,
    faqItems: Array.isArray(doc.faqItems) ? doc.faqItems : [],
    relatedPosts: Array.isArray(doc.relatedPosts) ? doc.relatedPosts : [],
  };
}

module.exports = {
  SITE_ORIGIN,
  escapeRegex,
  slugifyTitle,
  analyzeContentMetrics,
  sanitizeBlogHtml,
  buildPublicPublishedQuery,
  serializePublicCard,
  serializePublicDetail,
};
