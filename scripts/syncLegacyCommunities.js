/* eslint-disable no-console */
/**
 * Idempotent legacy community synchronization script (dry-run by default).
 *
 * Usage:
 *   node scripts/syncLegacyCommunities.js           # Dry run (no writes)
 *   node scripts/syncLegacyCommunities.js --apply   # Explicitly persist new communities
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Biodata = require('../src/models/Biodata');
const Community = require('../src/models/Community');
const { evaluateExploreEligibility } = require('../src/services/biodataEligibility');
const {
  ensurePredefinedCommunitiesSeeded,
  normalizeCommunityName,
  validateCommunityName,
} = require('../src/services/communityService');

async function run() {
  const apply = process.argv.includes('--apply');
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required to run community synchronization.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  await ensurePredefinedCommunitiesSeeded();

  const existingDocs = await Community.find({}).lean();
  const knownNorms = new Set();
  for (const doc of existingDocs) {
    knownNorms.add(doc.normalizedName);
    for (const a of doc.aliases || []) {
      knownNorms.add(normalizeCommunityName(a).normalized);
    }
  }

  const publicDocs = await Biodata.find({
    isPublic: true,
    isDeleted: { $ne: true },
    isBlocked: { $ne: true },
  }).lean();

  const report = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    totalInspected: publicDocs.length,
    existingCommunitiesFound: 0,
    newCommunitiesIdentified: [],
    duplicateEntriesSkipped: 0,
    invalidEntriesSkipped: 0,
    pendingEntries: [],
    errors: 0,
  };

  const seenInBatch = new Set();

  for (const doc of publicDocs) {
    try {
      const { eligible } = evaluateExploreEligibility(doc);
      if (!eligible) continue;

      const rawCaste = doc?.personalInfo?.caste || doc?.personalInfo?.community;
      if (!rawCaste || !String(rawCaste).trim()) continue;

      const check = validateCommunityName(String(rawCaste));
      if (!check.valid) {
        report.invalidEntriesSkipped += 1;
        continue;
      }

      if (knownNorms.has(check.normalizedName)) {
        report.existingCommunitiesFound += 1;
        continue;
      }

      if (seenInBatch.has(check.normalizedName)) {
        report.duplicateEntriesSkipped += 1;
        continue;
      }

      seenInBatch.add(check.normalizedName);
      if (check.suspicious) {
        report.pendingEntries.push(check.displayName);
      } else {
        report.newCommunitiesIdentified.push(check.displayName);
      }

      if (apply) {
        await Community.findOneAndUpdate(
          { normalizedName: check.normalizedName },
          {
            $setOnInsert: {
              name: check.displayName,
              hindiName: '',
              normalizedName: check.normalizedName,
              aliases: [],
              source: 'legacy',
              status: check.suspicious ? 'pending' : 'active',
            },
          },
          { upsert: true }
        );
      }
    } catch (err) {
      report.errors += 1;
      console.error(`Error inspecting biodata ${doc._id}:`, err.message);
    }
  }

  console.log(JSON.stringify(report, null, 2));
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
