const express = require('express');
const { protect, adminProtect } = require('../middleware/auth');
const { upload } = require('../config/cloudinary');
const controller = require('../controllers/blogController');

const router = express.Router();

router.use(protect, adminProtect);

// Specific subpaths before :id parameter routes
router.get('/categories', controller.adminGetCategories);
router.post('/categories', controller.adminCreateCategory);
router.patch('/categories/:id', controller.adminUpdateCategory);
router.delete('/categories/:id', controller.adminDeleteCategory);

router.post('/upload-image', (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Image must be 5 MB or smaller.'
          : err.message || 'Image upload failed';
      return res.status(400).json({ message: msg });
    }
    return next();
  });
}, controller.adminUploadBlogImage);

router.get('/', controller.adminGetBlogs);
router.get('/:id', controller.adminGetBlog);
router.post('/', controller.adminCreateBlog);
router.patch('/:id', controller.adminUpdateBlog);
router.patch('/:id/publish', controller.adminPublishBlog);
router.patch('/:id/archive', controller.adminArchiveBlog);
router.patch('/:id/feature', controller.adminFeatureBlog);
router.post('/:id/duplicate', controller.adminDuplicateBlog);
router.delete('/:id', controller.adminDeleteBlog);

module.exports = router;
