const express = require('express');
const controller = require('../controllers/blogController');

const router = express.Router();

// Static routes MUST be registered before /:slug to prevent slug collision
router.get('/featured', controller.getFeaturedBlog);
router.get('/categories', controller.getCategories);
router.get('/', controller.getBlogs);
router.get('/:slug/related', controller.getRelatedBlogs);
router.get('/:slug', controller.getBlogBySlug);

module.exports = router;
