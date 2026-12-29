const Biodata = require('../models/Biodata');
const User = require('../models/User');
const {
  evaluateExploreEligibility,
  normalizeGenderValue,
  toPublicExploreProfile,
} = require('./biodataEligibility');
const {
  getStateByCode,
  getDistrictByCode,
  validateStateDistrict,
} = require('./indiaLocationService');
const {
  getActiveCommunities,
  getCommunityMatchTokens,
  normalizeCommunityName,
} = require('./communityService');

const ALLOWED_SORTS = new Set(['recent', 'updated', 'age_asc', 'age_desc']);
const MAX_SEARCH_LENGTH = 100;
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 50;

const DEFAULT_FILTER_SENTINELS = new Set([
  '',
  'all',
  'all profiles',
  'all communities',
  'all states',
  'all districts',
  'all education',
  'all professions',
  'all religions',
  'all languages',
  'any',
  'any status',
  'any time',
  'null',
  'undefined',
]);

const cleanParam = (val, maxLen = MAX_SEARCH_LENGTH) => {
  if (val === null || val === undefined) return '';
  if (typeof val !== 'string' && typeof val !== 'number') return '';
  const trimmed = String(val).trim().slice(0, maxLen);
  if (DEFAULT_FILTER_SENTINELS.has(trimmed.toLowerCase())) return '';
  return trimmed;
};

const parseBoundedAge = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.max(18, Math.min(100, Math.floor(num)));
};

const parseAgeBounds = (query) => {
  let minAge = parseBoundedAge(query.minAge);
  let maxAge = parseBoundedAge(query.maxAge);

  const effectiveRange = cleanParam(query.age || query.ageRange, 30);
  if (effectiveRange && effectiveRange !== 'All') {
    if (effectiveRange.includes('-')) {
      const [lo, hi] = effectiveRange.split('-');
      if (minAge === null) minAge = parseBoundedAge(lo);
      if (maxAge === null) maxAge = parseBoundedAge(hi);
    } else if (effectiveRange.endsWith('+')) {
      if (minAge === null) minAge = parseBoundedAge(effectiveRange.replace('+', ''));
    }
  }

  if (minAge !== null && maxAge !== null && minAge > maxAge) {
    const tmp = minAge;
    minAge = maxAge;
    maxAge = tmp;
  }

  return { minAge, maxAge };
};

const PUBLIC_PROJECTION =
  '_id shortId userId isPublic isPrivate isDraft isDeleted isBlocked status visibility templateId photoURL photos.url gender lookingFor location personalInfo.fullName personalInfo.dob personalInfo.age personalInfo.gender personalInfo.sex personalInfo.lookingFor personalInfo.city personalInfo.district personalInfo.state personalInfo.religion personalInfo.caste personalInfo.community personalInfo.height personalInfo.maritalStatus personalInfo.motherTongue personalInfo.languagesKnown personalDetails.gender profile.gender educationInfo.highestQualification educationInfo.occupation educationInfo.occupationType createdAt updatedAt';

function buildFacets(eligibleRecords) {
  const educationsSet = new Set();
  const professionsSet = new Set();
  const maritalStatusesSet = new Set();
  const religionsSet = new Set();
  const communitiesMap = new Map();
  const languagesSet = new Set();

  for (const { profile } of eligibleRecords) {
    const p = profile.personalInfo || {};
    const e = profile.educationInfo || {};

    if (e.highestQualification) educationsSet.add(e.highestQualification);
    if (e.occupation) professionsSet.add(e.occupation);
    if (p.maritalStatus) maritalStatusesSet.add(p.maritalStatus);
    if (p.religion) religionsSet.add(p.religion);
    if (p.caste) {
      const lower = p.caste.toLowerCase();
      if (!communitiesMap.has(lower)) communitiesMap.set(lower, p.caste);
    }
    if (p.motherTongue) languagesSet.add(p.motherTongue);
    if (Array.isArray(p.languagesKnown)) {
      for (const l of p.languagesKnown) {
        if (l) languagesSet.add(l);
      }
    }
  }

  const sortAlpha = (arr) => Array.from(arr).sort((a, b) => a.localeCompare(b, 'en-IN'));

  return {
    educations: sortAlpha(educationsSet),
    professions: sortAlpha(professionsSet),
    maritalStatuses: sortAlpha(maritalStatusesSet),
    religions: sortAlpha(religionsSet),
    communities: sortAlpha(communitiesMap.values()),
    languages: sortAlpha(languagesSet),
  };
}

function matchesSearchAndFilters(profile, filters) {
  const p = profile.personalInfo || {};
  const loc = profile.location || {};
  const e = profile.educationInfo || {};

  if (filters.search) {
    const q = filters.search.normalize('NFC').toLowerCase();
    const hay = [
      p.fullName,
      p.caste,
      p.city,
      p.district,
      p.state,
      loc.city,
      loc.districtName,
      loc.stateName,
      e.highestQualification,
      e.occupation,
      e.occupationType,
    ]
      .filter(Boolean)
      .join(' ')
      .normalize('NFC')
      .toLowerCase();
    const directHit = hay.includes(q);
    const aliasHit =
      Array.isArray(filters.searchAliasTokens) &&
      filters.searchAliasTokens.length > 0 &&
      p.caste &&
      filters.searchAliasTokens.some((tok) =>
        normalizeCommunityName(p.caste).normalized.includes(tok)
      );
    if (!directHit && !aliasHit) return false;
  }

  if (filters.name) {
    if (!String(p.fullName || '').toLowerCase().includes(filters.name.toLowerCase())) {
      return false;
    }
  }

  if (filters.lookingFor) {
    const target = normalizeGenderValue(filters.lookingFor);
    if (!target || p.gender !== target) return false;
  }

  if (filters.minAge !== null && (p.age === null || p.age < filters.minAge)) {
    return false;
  }
  if (filters.maxAge !== null && (p.age === null || p.age > filters.maxAge)) {
    return false;
  }

  if (filters.stateCode) {
    const matchesCode = loc.stateCode && loc.stateCode === filters.stateCode;
    const matchesName =
      filters.stateName &&
      String(p.state || loc.stateName || '').toLowerCase() === filters.stateName.toLowerCase();
    if (!matchesCode && !matchesName) return false;
  } else if (filters.stateName) {
    if (String(p.state || loc.stateName || '').toLowerCase() !== filters.stateName.toLowerCase()) {
      return false;
    }
  }

  if (filters.districtCode) {
    const matchesDCode = loc.districtCode && loc.districtCode === filters.districtCode;
    const matchesDName =
      filters.districtName &&
      String(p.district || loc.districtName || '').toLowerCase() === filters.districtName.toLowerCase();
    if (!matchesDCode && !matchesDName) return false;
  } else if (filters.districtName) {
    if (
      String(p.district || loc.districtName || '').toLowerCase() !== filters.districtName.toLowerCase()
    ) {
      return false;
    }
  }

  if (filters.city) {
    const targetCity = filters.city.toLowerCase();
    const matchCity = String(p.city || loc.city || '').toLowerCase().includes(targetCity);
    const matchDistrict = String(p.district || loc.districtName || '').toLowerCase().includes(targetCity);
    const matchState = String(p.state || loc.stateName || '').toLowerCase().includes(targetCity);
    if (!matchCity && !matchDistrict && !matchState) return false;
  }

  if (filters.community) {
    if (filters.communityDisabled) {
      return false;
    }
    const profileCasteNorm = normalizeCommunityName(String(p.caste || '')).normalized;
    if (!profileCasteNorm) return false;
    const tokens = Array.isArray(filters.communityTokens) && filters.communityTokens.length > 0
      ? filters.communityTokens
      : [normalizeCommunityName(filters.community).normalized];
    const matched = tokens.some(
      (tok) => profileCasteNorm === tok || profileCasteNorm.includes(tok)
    );
    if (!matched) {
      return false;
    }
  }

  if (filters.education) {
    const targetEdu = filters.education.toLowerCase();
    if (!String(e.highestQualification || '').toLowerCase().includes(targetEdu)) {
      return false;
    }
  }

  if (filters.profession) {
    const targetProf = filters.profession.toLowerCase();
    const occMatch = String(e.occupation || '').toLowerCase().includes(targetProf);
    const typeMatch = String(e.occupationType || '').toLowerCase().includes(targetProf);
    if (!occMatch && !typeMatch) return false;
  }

  if (filters.maritalStatus) {
    if (String(p.maritalStatus || '').toLowerCase() !== filters.maritalStatus.toLowerCase()) {
      return false;
    }
  }

  if (filters.religion) {
    if (String(p.religion || '').toLowerCase() !== filters.religion.toLowerCase()) {
      return false;
    }
  }

  if (filters.language) {
    const targetLang = filters.language.toLowerCase();
    const mt = String(p.motherTongue || '').toLowerCase() === targetLang;
    const known = Array.isArray(p.languagesKnown)
      ? p.languagesKnown.some((l) => String(l).toLowerCase() === targetLang)
      : false;
    if (!mt && !known) return false;
  }

  if (filters.recent === 'added_7d' || filters.recent === 'added_30d') {
    const days = filters.recent === 'added_7d' ? 7 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    if (!profile.createdAt || new Date(profile.createdAt).getTime() < cutoff) {
      return false;
    }
  } else if (filters.recent === 'updated_7d' || filters.recent === 'updated_30d') {
    const days = filters.recent === 'updated_7d' ? 7 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const ts = new Date(profile.updatedAt || profile.createdAt).getTime();
    if (!ts || ts < cutoff) return false;
  }

  return true;
}

function sortProfiles(list, sortKey) {
  const compareIdsAsc = (a, b) => String(a._id).localeCompare(String(b._id));
  const compareIdsDesc = (a, b) => String(b._id).localeCompare(String(a._id));

  return [...list].sort((a, b) => {
    if (sortKey === 'updated') {
      const diff =
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime();
      return diff !== 0 ? diff : compareIdsDesc(a, b);
    }
    if (sortKey === 'age_asc') {
      const diff = (a.personalInfo?.age || 0) - (b.personalInfo?.age || 0);
      return diff !== 0 ? diff : compareIdsAsc(a, b);
    }
    if (sortKey === 'age_desc') {
      const diff = (b.personalInfo?.age || 0) - (a.personalInfo?.age || 0);
      return diff !== 0 ? diff : compareIdsDesc(a, b);
    }
    const diff = new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    return diff !== 0 ? diff : compareIdsDesc(a, b);
  });
}

async function getPublicExploreProfiles(rawInput = {}) {
  const pageNum = Math.max(parseInt(rawInput.page, 10) || 1, 1);
  const limitNum = Math.min(Math.max(parseInt(rawInput.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const rawSort = cleanParam(String(rawInput.sort || 'recent'), 20).toLowerCase();
  const sortKey = ALLOWED_SORTS.has(rawSort) ? rawSort : 'recent';

  const rawStateCode = cleanParam(String(rawInput.stateCode || ''), 16);
  const rawDistrictCode = cleanParam(String(rawInput.districtCode || ''), 16);

  // Reject invalid stateCode, invalid districtCode, or mismatched state/district combinations
  if (rawStateCode || rawDistrictCode) {
    const locCheck = validateStateDistrict(rawStateCode, rawDistrictCode);
    if (!locCheck.valid) {
      const err = new Error(locCheck.reason);
      err.status = 400;
      throw err;
    }
  }

  const stateObj = rawStateCode ? getStateByCode(rawStateCode) : null;
  const distObj = rawDistrictCode ? getDistrictByCode(rawDistrictCode) : null;

  const { minAge, maxAge } = parseAgeBounds(rawInput);
  const cityOrLocation = cleanParam(rawInput.city || rawInput.location);
  const communityVal = cleanParam(rawInput.community || rawInput.caste);
  const recentRaw = cleanParam(rawInput.recent, 24).toLowerCase();
  const communityMatch = communityVal
    ? await getCommunityMatchTokens(communityVal)
    : { disabled: false, tokens: [] };

  const searchQuery = cleanParam(rawInput.search || rawInput.q);
  let searchAliasTokens = [];
  if (searchQuery) {
    try {
      const searchMatch = await getCommunityMatchTokens(searchQuery);
      if (!searchMatch.disabled && Array.isArray(searchMatch.tokens)) {
        searchAliasTokens = searchMatch.tokens;
      }
    } catch {
      searchAliasTokens = [];
    }
  }

  const filters = {
    search: searchQuery,
    searchAliasTokens,
    name: cleanParam(rawInput.name),
    lookingFor: cleanParam(rawInput.lookingFor || rawInput.gender, 20),
    minAge,
    maxAge,
    stateCode: stateObj?.code || '',
    stateName: stateObj?.name || cleanParam(rawInput.state),
    districtCode: distObj?.code || '',
    districtName: distObj?.name || cleanParam(rawInput.district),
    city: cityOrLocation,
    community: communityVal,
    communityDisabled: communityMatch.disabled,
    communityTokens: communityMatch.tokens,
    education: cleanParam(rawInput.education),
    profession: cleanParam(rawInput.profession),
    maritalStatus: cleanParam(rawInput.maritalStatus),
    religion: cleanParam(rawInput.religion),
    language: cleanParam(rawInput.language),
    recent: ['added_7d', 'added_30d', 'updated_7d', 'updated_30d'].includes(recentRaw) ? recentRaw : '',
  };

  const disabledUsers = await User.find({
    $or: [{ isDisabled: true }, { isActive: false }],
  })
    .select('_id')
    .lean();
  const disabledUserIdSet = new Set(disabledUsers.map((u) => String(u._id)));

  const baseMongoQuery = {
    isPublic: true,
    isDeleted: { $ne: true },
    isBlocked: { $ne: true },
  };
  if (disabledUserIdSet.size > 0) {
    baseMongoQuery.userId = { $nin: disabledUsers.map((u) => u._id) };
  }

  const rawDocs = await Biodata.find(baseMongoQuery)
    .select(PUBLIC_PROJECTION)
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  const seenIds = new Set();
  const eligibleRecords = [];
  for (const doc of rawDocs) {
    const idKey = String(doc._id);
    if (seenIds.has(idKey)) continue;
    const ownerDisabled = doc.userId ? disabledUserIdSet.has(String(doc.userId)) : false;
    const { eligible, age, resolvedLocation } = evaluateExploreEligibility(doc, { ownerDisabled });
    if (!eligible) continue;
    seenIds.add(idKey);
    eligibleRecords.push({ profile: toPublicExploreProfile(doc, age, resolvedLocation) });
  }

  const totalEligiblePublic = eligibleRecords.length;
  const facets = buildFacets(eligibleRecords);
  try {
    const activeDirectory = await getActiveCommunities();
    if (Array.isArray(activeDirectory) && activeDirectory.length > 0) {
      facets.communities = activeDirectory.map((c) => c.name);
    }
  } catch {
    // Keep profile-derived facets if Community query fails independently
  }

  const filtered = eligibleRecords
    .map((r) => r.profile)
    .filter((profile) => matchesSearchAndFilters(profile, filters));

  const sorted = sortProfiles(filtered, sortKey);
  const total = sorted.length;
  const totalPages = total === 0 ? 1 : Math.ceil(total / limitNum);
  const skip = (pageNum - 1) * limitNum;
  const paginatedProfiles = skip < total ? sorted.slice(skip, skip + limitNum) : [];

  return {
    biodatas: paginatedProfiles,
    profiles: paginatedProfiles,
    totalEligiblePublic,
    facets,
    pagination: {
      page: pageNum,
      currentPage: pageNum,
      limit: limitNum,
      total,
      totalProfiles: total,
      totalPages,
      hasNextPage: pageNum < totalPages,
      hasPreviousPage: pageNum > 1 && total > 0,
    },
  };
}

module.exports = {
  getPublicExploreProfiles,
  ALLOWED_SORTS,
};
