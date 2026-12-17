const mongoose = require('mongoose');

const faqItemSchema = new mongoose.Schema(
  {
    question: { type: String, trim: true, maxlength: 300, required: true },
    answer: { type: String, trim: true, maxlength: 2000, required: true },
  },
  { _id: false }
);

const blogSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Article title is required'],
      trim: true,
      maxlength: [220, 'Title cannot exceed 220 characters'],
    },
    slug: {
      type: String,
      required: [true, 'Article slug is required'],
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: [160, 'Slug cannot exceed 160 characters'],
    },
    previousSlugs: {
      type: [String],
      default: [],
      index: true,
    },
    excerpt: {
      type: String,
      required: [true, 'Short description is required'],
      trim: true,
      maxlength: [500, 'Excerpt cannot exceed 500 characters'],
    },
    content: {
      type: String,
      required: [true, 'Article content is required'],
    },
    category: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      default: 'biodata-guides',
      index: true,
    },
    tags: {
      type: [String],
      default: [],
    },
    language: {
      type: String,
      enum: ['en', 'hi'],
      default: 'en',
      index: true,
    },
    coverImage: {
      type: String,
      trim: true,
      default: '',
    },
    coverImagePublicId: {
      type: String,
      trim: true,
      default: '',
    },
    imageAlt: {
      type: String,
      trim: true,
      maxlength: 220,
      default: '',
    },
    author: {
      name: { type: String, trim: true, maxlength: 120, default: 'AGUAA Editorial Team' },
      role: { type: String, trim: true, maxlength: 120, default: 'Matrimonial & Family Guides' },
    },
    status: {
      type: String,
      enum: ['draft', 'published', 'scheduled', 'archived'],
      default: 'draft',
      index: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
      index: true,
    },
    publishedAt: {
      type: Date,
      default: null,
      index: true,
    },
    scheduledAt: {
      type: Date,
      default: null,
      index: true,
    },
    readingTime: {
      type: Number,
      default: 4,
      min: 1,
    },
    wordCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    metaTitle: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    metaDescription: {
      type: String,
      trim: true,
      maxlength: 320,
      default: '',
    },
    canonicalUrl: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    ogImage: {
      type: String,
      trim: true,
      default: '',
    },
    faqItems: {
      type: [faqItemSchema],
      default: [],
    },
    relatedPosts: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Blog',
      },
    ],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

blogSchema.index({ status: 1, publishedAt: -1 });
blogSchema.index({ category: 1, status: 1, publishedAt: -1 });
blogSchema.index({ language: 1, status: 1, publishedAt: -1 });
blogSchema.index({ isFeatured: 1, status: 1, publishedAt: -1 });

module.exports = mongoose.model('Blog', blogSchema);
