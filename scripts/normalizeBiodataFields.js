/* eslint-disable no-console */
/**
 * Idempotent legacy biodata normalization script (DRY-RUN by default).
 *
 * - Never invents missing gender, caste, or ambiguous location values.
 * - Never overwrites valid canonical values.
 * - Safe rollback: take a MongoDB dump (`mongodump --uri="$MONGO_URI" --collection=biodatas --out=./backup`)
 *   before passing `--apply`, and restore via `mongorestore` if ever needed.
 *
 * Usage:
 *   node scripts/normalizeBiodataFields.js           # Dry run (read-only report)
 *   node scripts/normalizeBiodataFields.js --apply   # Explicitly write normalized fields
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Biodata = require('../src/models/Biodata');
const { normalizeGenderValue } = require('../src/services/biodataEligibility');
const { resolveLocationFromLegacyFields } = require('../src/services/indiaLocationService');
const { normalizeCommunityName } = require('../src/services/communityService');

async function run() {
  const apply = process.argv.includes('--apply');
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  const col = mongoose.connection.collection('biodatas');
  const docs = await col.find({}).toArray();

  const summary = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    totalInspected: docs.length,
    genderNormalized: 0,
    genderMissingLeftUnchanged: 0,
    genderInvalidReported: 0,
    locationBackfilled: 0,
    locationAmbiguousOrPartial: 0,
    communityNormalized: 0,
    skippedNoChanges: 0,
    errors: 0,
  };

  for (const doc of docs) {
    try {
      const pi = doc.personalInfo && typeof doc.personalInfo === 'object' ? doc.personalInfo : {};
      const $set = {};

      // 1. Gender normalization (only when explicitly present — NEVER inferred!)
      const rawGender =
        pi.gender || pi.sex || pi.lookingFor || doc.gender || doc.lookingFor || doc.personalDetails?.gender || doc.profile?.gender || '';
      if (!rawGender || !String(rawGender).trim()) {
        summary.genderMissingLeftUnchanged += 1;
      } else {
        const canonical = normalizeGenderValue(rawGender); // 'male' | 'female' | ''
        if (!canonical) {
          summary.genderInvalidReported += 1;
        } else if (pi.gender !== canonical) {
          $set['personalInfo.gender'] = canonical;
          summary.genderNormalized += 1;
        }
      }

      // 2. Location resolution (strictly unambiguous mappings only)
      const resolved = resolveLocationFromLegacyFields(doc);
      const existingLoc = doc.location && typeof doc.location === 'object' ? doc.location : {};
      if (resolved.stateCode && !existingLoc.stateCode) {
        $set['location.countryCode'] = 'IN';
        $set['location.stateCode'] = resolved.stateCode;
        $set['location.stateName'] = resolved.stateName;
        if (resolved.districtCode && !existingLoc.districtCode) {
          $set['location.districtCode'] = resolved.districtCode;
          $set['location.districtName'] = resolved.districtName;
        }
        if (resolved.city && !existingLoc.city) {
          $set['location.city'] = resolved.city;
        }
        if (!pi.state && resolved.stateName) $set['personalInfo.state'] = resolved.stateName;
        if (!pi.district && resolved.districtName) $set['personalInfo.district'] = resolved.districtName;
        summary.locationBackfilled += 1;
      } else if (!existingLoc.stateCode && (pi.city || pi.district)) {
        summary.locationAmbiguousOrPartial += 1;
      }

      // 3. Community whitespace/Unicode cleanup without merging distinct communities
      const rawCommunity = pi.caste || pi.community || '';
      if (rawCommunity && typeof rawCommunity === 'string') {
        const cleaned = normalizeCommunityName(rawCommunity).display;
        if (cleaned && cleaned !== pi.caste) {
          $set['personalInfo.caste'] = cleaned;
          summary.communityNormalized += 1;
        }
      }

      if (Object.keys($set).length === 0) {
        summary.skippedNoChanges += 1;
        continue;
      }

      if (apply) {
        await col.updateOne({ _id: doc._id }, { $set });
      }
    } catch (err) {
      summary.errors += 1;
      console.error(`Error normalizing biodata ${doc._id}:`, err.message);
    }
  }

  console.log(JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
