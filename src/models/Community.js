const mongoose = require('mongoose');

const communitySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Community name is required'],
      trim: true,
      minlength: [2, 'Community name must be at least 2 characters'],
      maxlength: [80, 'Community name must be at most 80 characters'],
    },
    hindiName: {
      type: String,
      trim: true,
      maxlength: [80, 'Hindi community name must be at most 80 characters'],
      default: '',
    },
    normalizedName: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    aliases: {
      type: [String],
      default: [],
    },
    source: {
      type: String,
      enum: ['predefined', 'user_submitted', 'admin', 'legacy'],
      default: 'user_submitted',
    },
    status: {
      type: String,
      enum: ['active', 'pending', 'disabled'],
      default: 'active',
      index: true,
    },
    mergedInto: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Community',
      default: null,
    },
  },
  { timestamps: true }
);

communitySchema.index({ status: 1, name: 1 });
communitySchema.index({ aliases: 1 });

module.exports = mongoose.model('Community', communitySchema);
