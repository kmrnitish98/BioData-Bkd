const Review = require('../models/Review');
const SiteSetting = require('../models/SiteSetting');

const SAMPLES_RETIRED_KEY = 'reviews_samples_retired';
const SAMPLE_RETIREMENT_THRESHOLD = 3;
const MAX_PUBLIC_REVIEWS = 15;

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const ELIGIBLE_CONSENT_QUERY = {
  $or: [{ consent: true }, { publicationConsent: true }],
};

/**
 * Checks whether sample testimonials have been permanently retired.
 * Automatically persists permanent retirement once 3+ verified reviews are approved.
 */
async function syncSampleRetirementFlag() {
  const existing = await SiteSetting.findOne({ key: SAMPLES_RETIRED_KEY }).lean();
  if (existing?.value === true) return true;

  const approvedCount = await Review.countDocuments({
    status: 'approved',
    emailVerified: true,
    ...ELIGIBLE_CONSENT_QUERY,
  });

  if (approvedCount >= SAMPLE_RETIREMENT_THRESHOLD) {
    await SiteSetting.findOneAndUpdate(
      { key: SAMPLES_RETIRED_KEY },
      { $set: { value: true } },
      { upsert: true, returnDocument: 'after' }
    );
    return true;
  }

  return false;
}

/**
 * Maps an approved Review document into a strictly sanitized public DTO.
 * Never includes private fields (email, approvedBy, rejectionReason, tokens).
 */
function serializePublicReview(doc) {
  return {
    id: String(doc._id),
    displayName: doc.displayName,
    message: doc.message,
    rating: typeof doc.rating === 'number' && doc.rating >= 1 && doc.rating <= 5 ? doc.rating : null,
    emailVerified: Boolean(doc.emailVerified),
    verifiedAt: doc.verifiedAt || doc.createdAt || null,
    approvedAt: doc.approvedAt || doc.createdAt || null,
    createdAt: doc.createdAt || null,
    isFeatured: Boolean(doc.isFeatured),
  };
}

/**
 * Returns up to 15 eligible approved reviews prioritized by featured flag then newest approval,
 * along with the permanent sample retirement status.
 */
async function getPublicReviews() {
  const samplesRetired = await syncSampleRetirementFlag();

  const docs = await Review.find({
    status: 'approved',
    isHidden: { $ne: true },
    emailVerified: true,
    ...ELIGIBLE_CONSENT_QUERY,
  })
    .sort({ isFeatured: -1, approvedAt: -1, createdAt: -1 })
    .limit(MAX_PUBLIC_REVIEWS)
    .select('_id displayName message rating emailVerified verifiedAt approvedAt createdAt isFeatured')
    .lean();

  return {
    reviews: docs.map(serializePublicReview),
    samplesRetired,
  };
}

/**
 * Saves an OTP-verified customer review in pending status (never accepts client approval/verified flags).
 */
async function createVerifiedPendingReview({ displayName, email, message, rating }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(displayName || '').trim();
  const cleanMsg = String(message || '').trim();

  // Duplicate guard (same user & message within 24 hours)
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const duplicate = await Review.findOne({
    email: normalizedEmail,
    message: cleanMsg,
    createdAt: { $gte: since24h },
  });
  if (duplicate) {
    return { review: duplicate, duplicate: true };
  }

  let parsedRating = null;
  if (rating !== undefined && rating !== null && rating !== '') {
    const num = Number(rating);
    if (Number.isInteger(num) && num >= 1 && num <= 5) {
      parsedRating = num;
    }
  }

  const review = await Review.create({
    displayName: cleanName,
    email: normalizedEmail,
    message: cleanMsg,
    rating: parsedRating,
    consent: true,
    publicationConsent: true,
    emailVerified: true,
    verifiedAt: new Date(),
    status: 'pending',
    isFeatured: false,
    isHidden: false,
    approvedBy: null,
    approvedAt: null,
    rejectedAt: null,
    rejectionReason: '',
  });

  return { review, duplicate: false };
}

/**
 * Computes real MongoDB statistics for Admin Review Dashboard & Sidebar badges.
 */
async function getReviewStats() {
  const [total, pending, approved, rejected, featured, hidden, ratingAgg, samplesRetired] =
    await Promise.all([
      Review.countDocuments(),
      Review.countDocuments({ status: 'pending' }),
      Review.countDocuments({ status: 'approved' }),
      Review.countDocuments({ status: 'rejected' }),
      Review.countDocuments({ status: 'approved', isFeatured: true, isHidden: { $ne: true } }),
      Review.countDocuments({ status: 'approved', isHidden: true }),
      Review.aggregate([
        { $match: { rating: { $gte: 1, $lte: 5 } } },
        {
          $group: {
            _id: null,
            avg: { $avg: '$rating' },
            count: { $sum: 1 },
          },
        },
      ]),
      syncSampleRetirementFlag(),
    ]);

  const agg = ratingAgg?.[0];
  return {
    total,
    pending,
    approved,
    rejected,
    featured,
    hidden,
    averageRating: agg?.avg ? Number(agg.avg.toFixed(1)) : null,
    ratedCount: agg?.count || 0,
    samplesRetired,
  };
}

/**
 * Fetches paginated & filtered reviews for Admin Review Management (includes admin-only email).
 */
async function getAdminReviews({
  page = 1,
  limit = 10,
  status = 'all',
  rating = 'all',
  search = '',
  sort = 'newest',
} = {}) {
  const pg = Math.max(1, parseInt(page, 10) || 1);
  const lim = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));

  const query = {};
  const statusKey = String(status || 'all').toLowerCase().trim();
  if (['pending', 'approved', 'rejected'].includes(statusKey)) {
    query.status = statusKey;
  } else if (statusKey === 'featured') {
    query.isFeatured = true;
  } else if (statusKey === 'hidden') {
    query.isHidden = true;
  }

  const ratingNum = parseInt(rating, 10);
  if (ratingNum >= 1 && ratingNum <= 5) {
    query.rating = ratingNum;
  }

  const cleanSearch = String(search || '').trim();
  if (cleanSearch) {
    const rx = new RegExp(escapeRegex(cleanSearch), 'i');
    query.$or = [{ displayName: rx }, { email: rx }, { message: rx }];
  }

  const sortOrder = sort === 'oldest' ? { createdAt: 1 } : { createdAt: -1 };

  const [reviews, totalReviews, stats] = await Promise.all([
    Review.find(query)
      .sort(sortOrder)
      .skip((pg - 1) * lim)
      .limit(lim)
      .select('+email')
      .lean(),
    Review.countDocuments(query),
    getReviewStats(),
  ]);

  return {
    reviews,
    pagination: {
      currentPage: pg,
      totalPages: Math.max(1, Math.ceil(totalReviews / lim)),
      totalReviews,
      limit: lim,
    },
    stats,
  };
}

/**
 * Applies a moderation state transition to a review safely.
 */
async function moderateReviewStatus(reviewId, nextStatus, { reason = '', adminId = null } = {}) {
  if (!['pending', 'approved', 'rejected'].includes(nextStatus)) {
    const err = new Error('Status must be pending, approved, or rejected');
    err.statusCode = 400;
    throw err;
  }

  const review = await Review.findById(reviewId).select('+email');
  if (!review) {
    const err = new Error('Review not found');
    err.statusCode = 404;
    throw err;
  }

  if (nextStatus === 'approved' && !review.emailVerified) {
    const err = new Error('Cannot approve an unverified review');
    err.statusCode = 400;
    throw err;
  }

  review.status = nextStatus;
  if (nextStatus === 'approved') {
    review.approvedAt = review.approvedAt || new Date();
    review.approvedBy = adminId || review.approvedBy || null;
    review.rejectedAt = null;
    review.rejectionReason = '';
    review.isHidden = false;
  } else if (nextStatus === 'rejected') {
    review.rejectedAt = new Date();
    review.rejectionReason = String(reason || '').trim().slice(0, 300);
    review.isFeatured = false;
    review.approvedAt = null;
  } else {
    // Restore to pending
    review.rejectedAt = null;
    review.rejectionReason = '';
    review.approvedAt = null;
    review.isFeatured = false;
    review.isHidden = false;
  }

  await review.save();
  await syncSampleRetirementFlag();
  return review;
}

module.exports = {
  SAMPLES_RETIRED_KEY,
  SAMPLE_RETIREMENT_THRESHOLD,
  MAX_PUBLIC_REVIEWS,
  syncSampleRetirementFlag,
  serializePublicReview,
  getPublicReviews,
  createVerifiedPendingReview,
  getReviewStats,
  getAdminReviews,
  moderateReviewStatus,
};
