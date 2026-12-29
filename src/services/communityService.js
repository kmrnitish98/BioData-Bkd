const Community = require('../models/Community');
const Biodata = require('../models/Biodata');
const { PREDEFINED_COMMUNITIES } = require('../data/predefinedCommunities');
const { evaluateExploreEligibility } = require('./biodataEligibility');

const EXCLUDED_CATEGORY_TOKENS = new Set(['general', 'obc', 'sc', 'st', 'ews']);
const RESERVED_LITERALS = new Set([
  'other',
  'others',
  'अन्य',
  'none',
  'na',
  'n/a',
  'nil',
  'null',
  'undefined',
  'unknown',
  'any',
  'all',
  'all communities',
  'test',
  'testing',
  'demo',
  'sample',
  'xyz',
  'abc',
]);

const URL_RE = /(?:https?:\/\/|www\.|\.(?:com|in|org|net|io|co|xyz|info)\b)/i;
const EMAIL_RE = /\S+@\S+\.\S+/i;
const PHONE_RE = /(?:\+?\d[\s\-()]*){7,}/;
const HTML_SCRIPT_RE = /<[^>]*>|javascript:|<\/?script/i;
const REPEATED_CHAR_RE = /(.)\1{4,}/u;
const NUMBERS_ONLY_RE = /^[\d\s\-_.]+$/;
const HAS_LETTER_RE = /\p{L}/u;
const SUSPICIOUS_TOKEN_RE =
  /(?:whatsapp|telegram|casino|lottery|loan|viagra|porn|sex|promo|offer|discount|call\s*me|dm\s*me)/i;

let seededPromise = null;

// Static approved alias lookup so existing DB rows match even before DB alias sync
const PREDEFINED_ALIAS_BY_NORM = new Map();
const PREDEFINED_GROUP_BY_TOKEN = new Map();
for (const item of PREDEFINED_COMMUNITIES) {
  const baseNorm = item.name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  const group = new Set([baseNorm]);
  for (const a of item.aliases || []) {
    const aNorm = String(a || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
    if (aNorm) group.add(aNorm);
  }
  PREDEFINED_ALIAS_BY_NORM.set(baseNorm, Array.from(group));
  for (const tok of group) {
    PREDEFINED_GROUP_BY_TOKEN.set(tok, { canonicalNorm: baseNorm, tokens: Array.from(group) });
  }
}

function normalizeCommunityName(raw) {
  if (typeof raw !== 'string') {
    return { display: '', normalized: '' };
  }
  const collapsed = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  return {
    display: collapsed,
    normalized: collapsed.toLowerCase(),
  };
}

function validateCommunityName(raw) {
  const { display, normalized } = normalizeCommunityName(raw);
  if (!display) {
    return { valid: false, reason: 'Community name cannot be empty.' };
  }
  if (display.length < 2 || display.length > 60) {
    return { valid: false, reason: 'Community name must be between 2 and 60 characters.' };
  }
  if (RESERVED_LITERALS.has(normalized)) {
    return { valid: false, reason: 'Please enter a specific community name instead of a placeholder.' };
  }
  if (EXCLUDED_CATEGORY_TOKENS.has(normalized)) {
    return {
      valid: false,
      reason: 'Please enter your community name rather than a reservation category (General/OBC/SC/ST).',
    };
  }
  if (NUMBERS_ONLY_RE.test(display) || !HAS_LETTER_RE.test(display)) {
    return { valid: false, reason: 'Community name must contain valid letters.' };
  }
  if (URL_RE.test(display) || EMAIL_RE.test(display) || PHONE_RE.test(display)) {
    return { valid: false, reason: 'Links, emails, and phone numbers are not allowed in community names.' };
  }
  if (HTML_SCRIPT_RE.test(display)) {
    return { valid: false, reason: 'HTML or script content is not allowed.' };
  }
  if (REPEATED_CHAR_RE.test(display.replace(/\s+/g, ''))) {
    return { valid: false, reason: 'Please enter a genuine community name without repeated characters.' };
  }

  const suspicious = SUSPICIOUS_TOKEN_RE.test(display);
  return {
    valid: true,
    displayName: display,
    normalizedName: normalized,
    suspicious,
  };
}

async function ensurePredefinedCommunitiesSeeded() {
  if (seededPromise) return seededPromise;

  seededPromise = (async () => {
    try {
      const ops = PREDEFINED_COMMUNITIES.map((item) => {
        const { display, normalized } = normalizeCommunityName(item.name);
        return {
          updateOne: {
            filter: { normalizedName: normalized },
            update: {
              $setOnInsert: {
                name: display,
                hindiName: item.hindiName || '',
                normalizedName: normalized,
                aliases: (item.aliases || []).map((a) => normalizeCommunityName(a).normalized).filter(Boolean),
                source: 'predefined',
                status: 'active',
              },
            },
            upsert: true,
          },
        };
      });
      if (ops.length > 0) {
        await Community.bulkWrite(ops, { ordered: false });
      }
    } catch (err) {
      seededPromise = null;
      throw err;
    }
  })();

  return seededPromise;
}

function resetCommunitySeedCache() {
  seededPromise = null;
}

async function resolveCommunityAlias(rawName) {
  const { normalized } = normalizeCommunityName(rawName);
  if (!normalized) return null;

  const doc = await Community.findOne({
    $or: [{ normalizedName: normalized }, { aliases: normalized }],
  }).lean();

  if (!doc) return null;
  if (doc.mergedInto) {
    const target = await Community.findById(doc.mergedInto).lean();
    if (target) return target;
  }
  return doc;
}

/**
 * Resolves or atomically registers a community name.
 * - Never reactivates an admin-disabled community.
 * - Never publishes community names from private biodatas.
 * - Flags suspicious entries as `pending` for admin moderation.
 */
async function findOrCreateCommunity(
  rawName,
  { source = 'user_submitted', isPublic = false, forceStatus = null } = {}
) {
  const check = validateCommunityName(rawName);
  if (!check.valid) {
    const err = new Error(check.reason);
    err.status = 400;
    throw err;
  }

  await ensurePredefinedCommunitiesSeeded();

  const existing = await resolveCommunityAlias(check.displayName);
  if (existing) {
    return {
      community: existing,
      created: false,
      canonicalName: existing.name,
      disabled: existing.status === 'disabled',
    };
  }

  // Private profiles must never expose private custom communities into public dropdowns
  if (source === 'user_submitted' && !isPublic && !forceStatus) {
    return {
      community: null,
      created: false,
      canonicalName: check.displayName,
      deferredPrivate: true,
    };
  }

  const targetStatus =
    forceStatus || (check.suspicious ? 'pending' : 'active');

  try {
    const doc = await Community.findOneAndUpdate(
      { normalizedName: check.normalizedName },
      {
        $setOnInsert: {
          name: check.displayName,
          hindiName: '',
          normalizedName: check.normalizedName,
          aliases: [],
          source,
          status: targetStatus,
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean();

    return {
      community: doc,
      created: true,
      canonicalName: doc.name,
      disabled: doc.status === 'disabled',
    };
  } catch (err) {
    if (err.code === 11000) {
      const raced = await Community.findOne({ normalizedName: check.normalizedName }).lean();
      if (raced) {
        return {
          community: raced,
          created: false,
          canonicalName: raced.name,
          disabled: raced.status === 'disabled',
        };
      }
    }
    throw err;
  }
}

/**
 * Returns sorted active communities combining centralized Community docs
 * and eligible public legacy biodata community values (never exposing disabled/pending/private entries).
 */
async function getActiveCommunities() {
  await ensurePredefinedCommunitiesSeeded();

  const allCommunityDocs = await Community.find({}).lean();
  const activeDocs = [];
  const suppressedNorms = new Set();

  for (const doc of allCommunityDocs) {
    if (doc.status === 'active' && !doc.mergedInto) {
      activeDocs.push(doc);
    } else {
      suppressedNorms.add(doc.normalizedName);
      for (const a of doc.aliases || []) {
        suppressedNorms.add(normalizeCommunityName(a).normalized);
      }
    }
  }

  const activeByNorm = new Map();
  for (const doc of activeDocs) {
    activeByNorm.set(doc.normalizedName, {
      id: String(doc._id),
      name: doc.name,
      hindiName: doc.hindiName || '',
      label: doc.hindiName ? `${doc.name} (${doc.hindiName})` : doc.name,
      normalizedName: doc.normalizedName,
      aliases: doc.aliases || [],
      source: doc.source,
    });
    for (const a of doc.aliases || []) {
      const aNorm = normalizeCommunityName(a).normalized;
      if (aNorm) suppressedNorms.add(aNorm); // alias maps to existing active entry, don't duplicate
    }
    for (const aNorm of PREDEFINED_ALIAS_BY_NORM.get(doc.normalizedName) || []) {
      if (aNorm !== doc.normalizedName) suppressedNorms.add(aNorm);
    }
  }

  // Merge eligible explicitly public legacy caste values not yet in Community collection
  const publicDocs = await Biodata.find({
    isPublic: true,
    isDeleted: { $ne: true },
    isBlocked: { $ne: true },
    'personalInfo.caste': { $exists: true, $ne: '' },
  })
    .select(
      '_id shortId userId isPublic isPrivate isDraft isDeleted isBlocked status visibility photoURL photos.url location personalInfo.fullName personalInfo.dob personalInfo.age personalInfo.city personalInfo.district personalInfo.caste educationInfo.highestQualification'
    )
    .lean();

  for (const doc of publicDocs) {
    const rawCaste = doc?.personalInfo?.caste;
    if (!rawCaste) continue;
    const { eligible } = evaluateExploreEligibility(doc);
    if (!eligible) continue;
    const check = validateCommunityName(rawCaste);
    if (!check.valid || check.suspicious) continue;
    if (activeByNorm.has(check.normalizedName) || suppressedNorms.has(check.normalizedName)) {
      continue;
    }
    activeByNorm.set(check.normalizedName, {
      id: `legacy:${check.normalizedName}`,
      name: check.displayName,
      hindiName: '',
      label: check.displayName,
      normalizedName: check.normalizedName,
      aliases: [],
      source: 'legacy',
    });
  }

  return Array.from(activeByNorm.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'en-IN')
  );
}

/**
 * Resolves search matching tokens (canonical name + normalized name + aliases) for Explore filtering.
 */
async function getCommunityMatchTokens(rawQuery) {
  const { display, normalized } = normalizeCommunityName(rawQuery);
  if (!normalized || RESERVED_LITERALS.has(normalized)) {
    return { disabled: false, tokens: [] };
  }

  await ensurePredefinedCommunitiesSeeded();
  const predefinedGroup = PREDEFINED_GROUP_BY_TOKEN.get(normalized);
  const doc =
    (await resolveCommunityAlias(display)) ||
    (predefinedGroup ? await resolveCommunityAlias(predefinedGroup.canonicalNorm) : null);

  if (doc && doc.status === 'disabled') {
    return { disabled: true, tokens: [] };
  }

  const tokens = new Set([normalized]);
  if (predefinedGroup) {
    for (const t of predefinedGroup.tokens) tokens.add(t);
  }
  if (doc) {
    tokens.add(doc.normalizedName);
    tokens.add(normalizeCommunityName(doc.name).normalized);
    for (const a of doc.aliases || []) {
      const aNorm = normalizeCommunityName(a).normalized;
      if (aNorm) tokens.add(aNorm);
    }
    for (const t of PREDEFINED_ALIAS_BY_NORM.get(doc.normalizedName) || []) {
      tokens.add(t);
    }
  }
  return { disabled: false, tokens: Array.from(tokens) };
}

async function updateCommunityStatus(id, nextStatus) {
  if (!['active', 'pending', 'disabled'].includes(nextStatus)) {
    const err = new Error('Status must be active, pending, or disabled.');
    err.status = 400;
    throw err;
  }
  const updated = await Community.findByIdAndUpdate(
    id,
    { $set: { status: nextStatus } },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) {
    const err = new Error('Community not found.');
    err.status = 404;
    throw err;
  }
  return updated;
}

module.exports = {
  PREDEFINED_COMMUNITIES,
  EXCLUDED_CATEGORY_TOKENS,
  normalizeCommunityName,
  validateCommunityName,
  ensurePredefinedCommunitiesSeeded,
  resetCommunitySeedCache,
  resolveCommunityAlias,
  findOrCreateCommunity,
  getActiveCommunities,
  getCommunityMatchTokens,
  updateCommunityStatus,
};
