const mongoose = require('mongoose');

const trustOtpSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    mode: {
      type: String,
      enum: ['help', 'review', 'contact'],
      required: true,
    },
    codeHash: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: '1h' },
    },
    attempts: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    used: {
      type: Boolean,
      default: false,
    },
    lastSentAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

trustOtpSchema.index({ email: 1, mode: 1, createdAt: -1 });

module.exports = mongoose.model('TrustOtp', trustOtpSchema);
