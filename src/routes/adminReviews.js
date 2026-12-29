const express = require('express');
const Review = require('../models/Review');
const { protect, adminProtect } = require('../middleware/auth');
const {
  getAdminReviews,
  getReviewStats,
  moderateReviewStatus,
} = require('../services/reviewService');

const router = express.Router();

// All admin review routes require authentication + admin role
router.use(protect, adminProtect);

// ── GET /api/admin/reviews/stats ──────────────────────────────────────────────
router.get('/stats', async (req, res) => {
  try {
    const stats = await getReviewStats();
    return res.json({ stats });
  } catch (err) {
    console.error('[AdminReviews] stats error:', err.message);
    return res.status(500).json({ message: 'Failed to load review statistics' });
  }
});

// ── GET /api/admin/reviews ────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const result = await getAdminReviews(req.query);
    return res.json(result);
  } catch (err) {
    console.error('[AdminReviews] list error:', err.message);
    return res.status(500).json({ message: 'Failed to fetch reviews' });
  }
});

// ── PATCH /api/admin/reviews/:id/status (compat + unified moderation) ─────────
router.patch('/:id/status', async (req, res) => {
  try {
    const { status, rejectionReason, reason } = req.body || {};
    const review = await moderateReviewStatus(req.params.id, status, {
      reason: rejectionReason || reason || '',
      adminId: req.user?._id,
    });
    const stats = await getReviewStats();
    return res.json({ success: true, review, stats });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    console.error('[AdminReviews] status error:', err.message);
    return res.status(500).json({ message: 'Failed to update review status' });
  }
});

// ── PATCH /api/admin/reviews/:id/approve ──────────────────────────────────────
router.patch('/:id/approve', async (req, res) => {
  try {
    const review = await moderateReviewStatus(req.params.id, 'approved', {
      adminId: req.user?._id,
    });
    const stats = await getReviewStats();
    return res.json({ success: true, review, stats });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ message: err.message });
    console.error('[AdminReviews] approve error:', err.message);
    return res.status(500).json({ message: 'Failed to approve review' });
  }
});

// ── PATCH /api/admin/reviews/:id/reject ───────────────────────────────────────
router.patch('/:id/reject', async (req, res) => {
  try {
    const review = await moderateReviewStatus(req.params.id, 'rejected', {
      reason: req.body?.reason || req.body?.rejectionReason || '',
      adminId: req.user?._id,
    });
    const stats = await getReviewStats();
    return res.json({ success: true, review, stats });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ message: err.message });
    console.error('[AdminReviews] reject error:', err.message);
    return res.status(500).json({ message: 'Failed to reject review' });
  }
});

// ── PATCH /api/admin/reviews/:id/restore ──────────────────────────────────────
router.patch('/:id/restore', async (req, res) => {
  try {
    const review = await moderateReviewStatus(req.params.id, 'pending', {
      adminId: req.user?._id,
    });
    const stats = await getReviewStats();
    return res.json({ success: true, review, stats });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ message: err.message });
    console.error('[AdminReviews] restore error:', err.message);
    return res.status(500).json({ message: 'Failed to restore review' });
  }
});

// ── PATCH /api/admin/reviews/:id/feature ──────────────────────────────────────
router.patch('/:id/feature', async (req, res) => {
  try {
    const review = await Review.findById(req.params.id).select('+email');
    if (!review) return res.status(404).json({ message: 'Review not found' });

    if (review.status !== 'approved' && !review.isFeatured) {
      return res.status(400).json({ message: 'Only approved reviews can be featured.' });
    }

    review.isFeatured = !review.isFeatured;
    await review.save();
    const stats = await getReviewStats();
    return res.json({ success: true, review, stats });
  } catch (err) {
    console.error('[AdminReviews] feature error:', err.message);
    return res.status(500).json({ message: 'Failed to update featured state' });
  }
});

// ── PATCH /api/admin/reviews/:id/visibility ───────────────────────────────────
router.patch('/:id/visibility', async (req, res) => {
  try {
    const review = await Review.findById(req.params.id).select('+email');
    if (!review) return res.status(404).json({ message: 'Review not found' });

    review.isHidden = !review.isHidden;
    await review.save();
    const stats = await getReviewStats();
    return res.json({ success: true, review, stats });
  } catch (err) {
    console.error('[AdminReviews] visibility error:', err.message);
    return res.status(500).json({ message: 'Failed to update visibility' });
  }
});

// ── DELETE /api/admin/reviews/:id ─────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const review = await Review.findByIdAndDelete(req.params.id);
    if (!review) return res.status(404).json({ message: 'Review not found' });
    const stats = await getReviewStats();
    return res.json({ success: true, message: 'Review deleted', stats });
  } catch (err) {
    console.error('[AdminReviews] delete error:', err.message);
    return res.status(500).json({ message: 'Failed to delete review' });
  }
});

module.exports = router;
