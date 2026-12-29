const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    displayName: {
      type: String,
      required: [true, 'Display name is required'],
      trim: true,
      minlength: [1, 'Display name is required'],
      maxlength: [40, 'Display name must be at most 40 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      trim: true,
      lowercase: true,
      select: false,
    },
    message: {
      type: String,
      required: [true, 'Review message is required'],
      trim: true,
      minlength: [5, 'Review must be at least 5 characters'],
      maxlength: [240, 'Review must be at most 240 characters'],
    },
    rating: {
      type: Number,
      default: null,
      validate: {
        validator: (v) =>
          v === null || v === undefined || (Number.isInteger(v) && v >= 1 && v <= 5),
        message: 'Rating must be an integer between 1 and 5',
      },
    },
    consent: {
      type: Boolean,
      default: false,
    },
    publicationConsent: {
      type: Boolean,
      default: false,
    },
    emailVerified: {
      type: Boolean,
      default: true,
    },
    verifiedAt: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
      index: true,
    },
    isHidden: {
      type: Boolean,
      default: false,
      index: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: [300, 'Rejection reason must be at most 300 characters'],
      default: '',
    },
  },
  { timestamps: true }
);

// Maintain seamless compatibility between legacy `consent` and `publicationConsent` (Mongoose 9 sync hook)
reviewSchema.pre('validate', function syncConsentFields() {
  const agreed = this.consent === true || this.publicationConsent === true;
  if (!agreed) {
    this.invalidate('consent', 'Publication consent is required');
  } else {
    this.consent = true;
    this.publicationConsent = true;
  }
});

reviewSchema.index({ status: 1, isHidden: 1, isFeatured: -1, approvedAt: -1, createdAt: -1 });
reviewSchema.index({ email: 1, createdAt: -1 });

module.exports = mongoose.model('Review', reviewSchema);
