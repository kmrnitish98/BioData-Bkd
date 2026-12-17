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
    consent: {
      type: Boolean,
      required: true,
      validate: {
        validator: (v) => v === true,
        message: 'Publication consent is required',
      },
    },
    emailVerified: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

reviewSchema.index({ status: 1, approvedAt: -1, createdAt: -1 });

module.exports = mongoose.model('Review', reviewSchema);
