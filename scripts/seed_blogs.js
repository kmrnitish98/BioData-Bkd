/**
 * Idempotent starter blog seed runner for local/development databases ONLY.
 * Refuses to run when NODE_ENV === 'production' unless ALLOW_PRODUCTION_SEED === 'true'.
 *
 * Usage:
 *   node scripts/seed_blogs.js            # inserts 9 starter articles as drafts
 *   node scripts/seed_blogs.js --publish  # inserts 9 starter articles as published
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Blog = require('../src/models/Blog');
const { ensureDefaultCategories } = require('../src/models/BlogCategory');
const { seedStarterBlogs } = require('../src/seeds/starterBlogs');

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    console.error('Refusing to seed production database without explicit ALLOW_PRODUCTION_SEED=true.');
    process.exit(1);
  }

  const publish = process.argv.includes('--publish');
  await connectDB();
  await ensureDefaultCategories();
  const docs = await seedStarterBlogs(Blog, { defaultStatus: publish ? 'published' : 'draft' });
  console.log(`Seeded ${docs.length} starter blog articles (status=${publish ? 'published' : 'draft'}).`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
