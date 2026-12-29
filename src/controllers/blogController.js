const blogService = require('../services/blogService');
const { BlogCategory, ensureDefaultCategories } = require('../models/BlogCategory');
const { slugifyTitle } = require('../utils/blogHelpers');
const { validateBlogInput } = require('../validators/blogValidator');

// ── Public Handlers ───────────────────────────────────────────────────────────

async function getBlogs(req, res, next) {
  try {
    const { page, limit, category, language, search, excludeSlug } = req.query;
    const data = await blogService.listPublicBlogs({
      page,
      limit,
      category,
      language,
      search,
      excludeSlug,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
}

async function getFeaturedBlog(req, res, next) {
  try {
    const blog = await blogService.getFeaturedPublicBlog();
    res.json({ blog });
  } catch (err) {
    next(err);
  }
}

async function getCategories(req, res, next) {
  try {
    const categories = await blogService.listPublicCategories();
    res.json({ categories });
  } catch (err) {
    next(err);
  }
}

async function getBlogBySlug(req, res, next) {
  try {
    const result = await blogService.getPublicBlogBySlug(req.params.slug);
    if (!result.found) {
      if (result.redirectTo) {
        return res.status(301).json({ redirectTo: result.redirectTo });
      }
      return res.status(404).json({ message: 'Article not found' });
    }
    return res.json({ blog: result.blog, navigation: result.navigation });
  } catch (err) {
    return next(err);
  }
}

async function getRelatedBlogs(req, res, next) {
  try {
    const blogs = await blogService.getRelatedPublicBlogs(req.params.slug, 3);
    res.json({ blogs });
  } catch (err) {
    next(err);
  }
}

// ── Admin Handlers ────────────────────────────────────────────────────────────

async function adminGetBlogs(req, res, next) {
  try {
    const { page, limit, status, category, language, search } = req.query;
    const data = await blogService.listAdminBlogs({
      page,
      limit,
      status,
      category,
      language,
      search,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
}

async function adminGetBlog(req, res, next) {
  try {
    const blog = await blogService.getAdminBlogById(req.params.id);
    if (!blog) return res.status(404).json({ message: 'Article not found' });
    return res.json({ blog });
  } catch (err) {
    return next(err);
  }
}

async function adminCreateBlog(req, res, next) {
  try {
    const check = validateBlogInput(req.body, { partial: false });
    if (!check.ok) return res.status(400).json({ message: check.message });
    const blog = await blogService.createAdminBlog(check.data, req.user?._id);
    return res.status(201).json({ blog });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Slug already exists. Please choose another unique slug.' });
    }
    return next(err);
  }
}

async function adminUpdateBlog(req, res, next) {
  try {
    const check = validateBlogInput(req.body, { partial: true });
    if (!check.ok) return res.status(400).json({ message: check.message });
    const blog = await blogService.updateAdminBlog(req.params.id, check.data, req.user?._id);
    return res.json({ blog });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Slug already exists. Please choose another unique slug.' });
    }
    return next(err);
  }
}

async function adminPublishBlog(req, res, next) {
  try {
    const desired = req.body?.status === 'draft' ? 'draft' : 'published';
    const blog = await blogService.setAdminBlogStatus(req.params.id, desired, req.user?._id);
    res.json({ blog });
  } catch (err) {
    next(err);
  }
}

async function adminArchiveBlog(req, res, next) {
  try {
    const blog = await blogService.setAdminBlogStatus(req.params.id, 'archived', req.user?._id);
    res.json({ blog });
  } catch (err) {
    next(err);
  }
}

async function adminFeatureBlog(req, res, next) {
  try {
    const blog = await blogService.toggleAdminBlogFeature(req.params.id, req.user?._id);
    res.json({ blog });
  } catch (err) {
    next(err);
  }
}

async function adminDuplicateBlog(req, res, next) {
  try {
    const blog = await blogService.duplicateAdminBlog(req.params.id, req.user?._id);
    res.status(201).json({ blog });
  } catch (err) {
    next(err);
  }
}

async function adminDeleteBlog(req, res, next) {
  try {
    await blogService.deleteAdminBlog(req.params.id);
    res.json({ message: 'Article deleted successfully' });
  } catch (err) {
    next(err);
  }
}

async function adminUploadBlogImage(req, res) {
  if (!req.file) {
    return res.status(400).json({ message: 'No valid image file uploaded (JPG, PNG, WebP up to 5 MB).' });
  }
  const url = req.file.path || req.file.secure_url || '';
  const publicId = req.file.filename || req.file.public_id || '';
  return res.json({ url, publicId });
}

async function adminGetCategories(req, res, next) {
  try {
    await ensureDefaultCategories();
    const categories = await BlogCategory.find().sort({ sortOrder: 1, name: 1 }).lean();
    res.json({ categories });
  } catch (err) {
    next(err);
  }
}

async function adminCreateCategory(req, res, next) {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name || name.length < 2) {
      return res.status(400).json({ message: 'Category name is required' });
    }
    const slug = slugifyTitle(req.body?.slug || name, 'category');
    const category = await BlogCategory.create({
      slug,
      name,
      nameHi: String(req.body?.nameHi || '').trim(),
      description: String(req.body?.description || '').trim(),
      icon: String(req.body?.icon || 'book-open').trim(),
      sortOrder: Number(req.body?.sortOrder) || 10,
    });
    return res.status(201).json({ category });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Category slug already exists.' });
    }
    return next(err);
  }
}

async function adminUpdateCategory(req, res, next) {
  try {
    const updates = {};
    if (req.body?.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body?.nameHi !== undefined) updates.nameHi = String(req.body.nameHi).trim();
    if (req.body?.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body?.sortOrder !== undefined) updates.sortOrder = Number(req.body.sortOrder) || 10;

    const category = await BlogCategory.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    ).lean();
    if (!category) return res.status(404).json({ message: 'Category not found' });
    return res.json({ category });
  } catch (err) {
    return next(err);
  }
}

async function adminDeleteCategory(req, res, next) {
  try {
    const cat = await BlogCategory.findByIdAndDelete(req.params.id).lean();
    if (!cat) return res.status(404).json({ message: 'Category not found' });
    return res.json({ message: 'Category deleted' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getBlogs,
  getFeaturedBlog,
  getCategories,
  getBlogBySlug,
  getRelatedBlogs,
  adminGetBlogs,
  adminGetBlog,
  adminCreateBlog,
  adminUpdateBlog,
  adminPublishBlog,
  adminArchiveBlog,
  adminFeatureBlog,
  adminDuplicateBlog,
  adminDeleteBlog,
  adminUploadBlogImage,
  adminGetCategories,
  adminCreateCategory,
  adminUpdateCategory,
  adminDeleteCategory,
};
