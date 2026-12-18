/**
 * Safe read-only review diagnostic script.
 * Prints strictly aggregated status counts and schema flags without exposing customer PII or secrets.
 *
 * Usage (from backend/):
 *   node scripts/diagnose_reviews.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Review = require('../src/models/Review');
const SiteSetting = require('../src/models/SiteSetting');

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
  const dbName = mongoose.connection.name;
  const collectionName = Review.collection.collectionName;

  const [byStatus, hiddenCount, unverifiedCount, samplesRetiredDoc] = await Promise.all([
    Review.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]),
    Review.countDocuments({ isHidden: true }),
    Review.countDocuments({ emailVerified: { $ne: true } }),
    SiteSetting.findOne({ key: 'reviews_samples_retired' }).lean(),
  ]);

  const statusCounts = { pending: 0, approved: 0, rejected: 0, other: 0 };
  for (const row of byStatus) {
    const key = row._id;
    if (key === 'pending' || key === 'approved' || key === 'rejected') {
      statusCounts[key] = row.count;
    } else {
      statusCounts.other += row.count;
    }
  }

  console.log(
    JSON.stringify(
      {
        database: dbName,
        collection: collectionName,
        totalReviews:
          statusCounts.pending + statusCounts.approved + statusCounts.rejected + statusCounts.other,
        statusCounts,
        hiddenReviews: hiddenCount,
        unverifiedReviews: unverifiedCount,
        samplesRetired: Boolean(samplesRetiredDoc?.value),
      },
      null,
      2
    )
  );

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Diagnostic failed:', err.message);
  process.exit(1);
});
