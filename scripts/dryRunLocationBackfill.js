/**
 * Dry-run migration inspection script for legacy Biodata records.
 * Safely inspects location fields without modifying production data unless
 * explicitly invoked with `--apply`.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Biodata = require('../src/models/Biodata');
const { resolveLocationFromLegacyFields, DATASET_META } = require('../src/services/indiaLocationService');

const shouldApply = process.argv.includes('--apply');

async function main() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required.');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);

  const docs = await Biodata.find().select('_id location personalInfo.city personalInfo.district personalInfo.state').lean();
  let alreadyStructured = 0;
  let unambiguouslyResolvable = 0;
  let ambiguousOrMissing = 0;
  let updatedCount = 0;

  for (const doc of docs) {
    if (doc.location?.stateCode && doc.location?.districtCode) {
      alreadyStructured += 1;
      continue;
    }
    const resolved = resolveLocationFromLegacyFields(doc);
    if (resolved.stateCode && resolved.districtCode) {
      unambiguouslyResolvable += 1;
      if (shouldApply) {
        await Biodata.updateOne(
          { _id: doc._id },
          { $set: { location: resolved } }
        );
        updatedCount += 1;
      }
    } else {
      ambiguousOrMissing += 1;
    }
  }

  console.log('=== AGUAA Location Backfill Report ===');
  console.log(`Mode: ${shouldApply ? 'APPLY' : 'DRY-RUN (no writes)'}`);
  console.log(`Dataset: ${DATASET_META.statesCount} states/UTs, ${DATASET_META.districtsCount} districts`);
  console.log(`Total biodata records: ${docs.length}`);
  console.log(`Already structured: ${alreadyStructured}`);
  console.log(`Unambiguously resolvable: ${unambiguouslyResolvable}`);
  console.log(`Ambiguous or missing (preserved untouched): ${ambiguousOrMissing}`);
  if (shouldApply) console.log(`Updated: ${updatedCount}`);

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
