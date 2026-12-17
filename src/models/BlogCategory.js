const mongoose = require('mongoose');

const DEFAULT_CATEGORIES = [
  {
    slug: 'biodata-guides',
    name: 'Biodata Guides',
    nameHi: 'बायोडाटा गाइड',
    description: 'Practical guides, examples, and formatting advice for Indian marriage biodatas.',
    icon: 'file-text',
    sortOrder: 1,
  },
  {
    slug: 'matrimonial',
    name: 'Matrimonial',
    nameHi: 'वैवाहिक मार्गदर्शन',
    description: 'Honest conversations, safety tips, and guidance for arranged marriage journeys.',
    icon: 'heart-handshake',
    sortOrder: 2,
  },
  {
    slug: 'wedding-planning',
    name: 'Wedding Planning',
    nameHi: 'शादी की तैयारी',
    description: 'Checklists, family budget planning, and regional wedding rituals across India.',
    icon: 'sparkles',
    sortOrder: 3,
  },
  {
    slug: 'relationships',
    name: 'Relationships',
    nameHi: 'रिश्ते और परिवार',
    description: 'Building mutual respect, trust, and clear communication between families.',
    icon: 'users',
    sortOrder: 4,
  },
];

const blogCategorySchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 80,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    nameHi: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    icon: {
      type: String,
      trim: true,
      default: 'book-open',
    },
    sortOrder: {
      type: Number,
      default: 10,
    },
  },
  { timestamps: true }
);

const BlogCategory = mongoose.model('BlogCategory', blogCategorySchema);

async function ensureDefaultCategories() {
  const existingCount = await BlogCategory.countDocuments();
  if (existingCount === 0) {
    await BlogCategory.insertMany(DEFAULT_CATEGORIES, { ordered: false }).catch(() => {});
  }
}

module.exports = {
  BlogCategory,
  DEFAULT_CATEGORIES,
  ensureDefaultCategories,
};
