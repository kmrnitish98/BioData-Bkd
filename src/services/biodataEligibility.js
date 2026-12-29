/**
 * Centralized profile completeness, data quality, and public field allowlist
 * for AGUAA Explore and Homepage discovery.
 */

const { resolveLocationFromLegacyFields } = require('./indiaLocationService');

const PLACEHOLDER_TEXT_RE =
  /^(?:|n\/?a|na|none|null|undefined|unknown|not\s*specified|not\s*applicable|nil|test|testing|demo|sample|xyz|abc|[-–—_.]+)$/i;

const INVALID_PHOTO_RE =
  /(?:placeholder|fallback|default[-_]?avatar|no[-_]?photo|no[-_]?image|avatar[-_]?default|blank\.png|empty\.png)/i;

const DISALLOWED_STATUSES = new Set([
  'draft',
  'incomplete',
  'pending',
  'rejected',
  'blocked',
  'inactive',
  'deleted',
  'suspended',
]);

const DISALLOWED_VISIBILITIES = new Set([
  'private',
  'hidden',
  'draft',
  'unlisted',
]);

const LETTER_RE = /\p{L}/gu;
const REPEATED_SINGLE_CHAR_RE = /^(.)\1{2,}$/i;
const KEYBOARD_MASH_RE = /^(?:asdf+|qwer+|zxcv+|aaaa+|xxxx+|1234+)$/i;
const RECOGNIZED_NUMERIC_EDU_RE = /^(?:10|12)(?:th)?(?:\s*(?:pass|board|class|std))?$|^10\s*\+\s*2$/i;
const MALFORMED_CLASS_TYPO_RE = /^(?:10|12)(?!th\b)[a-z]{1,3}$/i;

const cleanString = (val) => (typeof val === 'string' ? val.trim() : '');

function calculateAgeFromDob(rawDob) {
  if (!rawDob) return null;
  let birth = null;

  if (rawDob instanceof Date) {
    birth = rawDob;
  } else if (typeof rawDob === 'string') {
    const trimmed = rawDob.trim();
    if (!trimmed) return null;

    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      const [y, m, d] = trimmed.slice(0, 10).split('-').map(Number);
      birth = new Date(Date.UTC(y, m - 1, d));
      if (
        birth.getUTCFullYear() !== y ||
        birth.getUTCMonth() !== m - 1 ||
        birth.getUTCDate() !== d
      ) {
        return null;
      }
    } else if (/^\d{2}[/-]\d{2}[/-]\d{4}$/.test(trimmed)) {
      const [d, m, y] = trimmed.split(/[/-]/).map(Number);
      birth = new Date(Date.UTC(y, m - 1, d));
      if (
        birth.getUTCFullYear() !== y ||
        birth.getUTCMonth() !== m - 1 ||
        birth.getUTCDate() !== d
      ) {
        return null;
      }
    } else {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) birth = parsed;
    }
  }

  if (!birth || Number.isNaN(birth.getTime())) return null;

  const now = new Date();
  if (birth.getTime() > now.getTime()) return null;

  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - birth.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }

  if (!Number.isFinite(age) || age < 0 || age > 120) return null;
  return age;
}

function resolveAdultAge(personalInfo = {}) {
  const dobAge = calculateAgeFromDob(personalInfo?.dob);
  if (dobAge !== null) return dobAge >= 18 && dobAge <= 100 ? dobAge : null;

  const numericAge = Number(personalInfo?.age);
  if (Number.isInteger(numericAge) && numericAge >= 18 && numericAge <= 100) {
    return numericAge;
  }
  return null;
}

function isMeaningfulText(raw, { minLetters = 2 } = {}) {
  const text = cleanString(raw);
  if (!text || PLACEHOLDER_TEXT_RE.test(text)) return false;
  if (REPEATED_SINGLE_CHAR_RE.test(text.replace(/\s+/g, ''))) return false;
  if (KEYBOARD_MASH_RE.test(text.replace(/\s+/g, ''))) return false;
  const letters = text.match(LETTER_RE);
  return Array.isArray(letters) && letters.length >= minLetters;
}

function isValidEducationText(raw) {
  const text = cleanString(raw);
  if (!text || PLACEHOLDER_TEXT_RE.test(text)) return false;

  const compact = text.replace(/\s+/g, '');
  if (RECOGNIZED_NUMERIC_EDU_RE.test(text)) return true;
  if (MALFORMED_CLASS_TYPO_RE.test(compact)) return false;

  if (REPEATED_SINGLE_CHAR_RE.test(compact) || KEYBOARD_MASH_RE.test(compact)) {
    return false;
  }

  const letters = text.match(LETTER_RE);
  if (!letters || letters.length < 2) return false;
  if (/^\d/.test(compact) && !/^(?:10th|12th|10\+2)/i.test(compact)) {
    return false;
  }
  return true;
}

function extractPrimaryPhotoUrl(doc) {
  if (!doc || typeof doc !== 'object') return '';
  const direct = cleanString(doc.photoURL);
  if (direct && !INVALID_PHOTO_RE.test(direct) && /^(?:https?:\/\/|\/|data:image\/)/i.test(direct)) {
    return direct;
  }
  if (Array.isArray(doc.photos)) {
    for (const p of doc.photos) {
      const candidate = typeof p === 'string' ? cleanString(p) : cleanString(p?.url);
      if (candidate && !INVALID_PHOTO_RE.test(candidate) && /^(?:https?:\/\/|\/|data:image\/)/i.test(candidate)) {
        return candidate;
      }
    }
  }
  return '';
}

function isValidPhotoUrl(doc) {
  return Boolean(extractPrimaryPhotoUrl(doc));
}

function evaluateExploreEligibility(doc, { ownerDisabled = false } = {}) {
  if (!doc || typeof doc !== 'object') {
    return { eligible: false, age: null, missingFields: ['profile'] };
  }

  const missingFields = [];
  const personal = doc.personalInfo && typeof doc.personalInfo === 'object' ? doc.personalInfo : {};
  const education = doc.educationInfo && typeof doc.educationInfo === 'object' ? doc.educationInfo : {};
  const resolvedLoc = resolveLocationFromLegacyFields(doc);

  const isPublished =
    doc.isPublic === true &&
    doc.isPrivate !== true &&
    doc.isDraft !== true &&
    doc.isDeleted !== true &&
    doc.isBlocked !== true &&
    !DISALLOWED_STATUSES.has(cleanString(doc.status).toLowerCase()) &&
    !DISALLOWED_VISIBILITIES.has(cleanString(doc.visibility).toLowerCase());

  if (!isPublished) missingFields.push('publicConsent');
  if (ownerDisabled) missingFields.push('activeAccount');

  if (!isMeaningfulText(personal.fullName)) missingFields.push('fullName');

  const age = resolveAdultAge(personal);
  if (age === null) missingFields.push('adultAge');

  if (!isValidPhotoUrl(doc)) missingFields.push('photo');

  const hasLocation =
    isMeaningfulText(resolvedLoc.city) ||
    isMeaningfulText(resolvedLoc.districtName) ||
    isMeaningfulText(personal.city) ||
    isMeaningfulText(personal.district);
  if (!hasLocation) missingFields.push('location');

  if (!isValidEducationText(education.highestQualification)) {
    missingFields.push('education');
  }

  return {
    eligible: missingFields.length === 0,
    age,
    resolvedLocation: resolvedLoc,
    missingFields,
  };
}

const FEMALE_GENDER_TOKENS = new Set([
  'female',
  'bride',
  'woman',
  'girl',
  'f',
  'दुल्हन',
  'लड़की',
  'महिला',
]);
const MALE_GENDER_TOKENS = new Set([
  'male',
  'groom',
  'man',
  'boy',
  'm',
  'दूल्हा',
  'लड़का',
  'पुरुष',
]);

function normalizeGenderValue(rawGender) {
  const lower = cleanString(rawGender).normalize('NFC').toLowerCase();
  if (!lower) return '';
  if (FEMALE_GENDER_TOKENS.has(lower)) return 'female';
  if (MALE_GENDER_TOKENS.has(lower)) return 'male';
  return '';
}

function resolveDocGender(doc = {}) {
  const personal = doc.personalInfo && typeof doc.personalInfo === 'object' ? doc.personalInfo : {};
  return normalizeGenderValue(
    personal.gender ||
      personal.sex ||
      personal.lookingFor ||
      doc.gender ||
      doc.lookingFor ||
      doc.personalDetails?.gender ||
      doc.profile?.gender
  );
}

function toPublicExploreProfile(doc, computedAge, preResolvedLocation = null) {
  const personal = doc.personalInfo || {};
  const education = doc.educationInfo || {};
  const primaryPhoto = extractPrimaryPhotoUrl(doc);
  const publicPhotos = Array.isArray(doc.photos)
    ? doc.photos
        .map((p) => {
          const url = typeof p === 'string' ? cleanString(p) : cleanString(p?.url);
          return url && !INVALID_PHOTO_RE.test(url) ? { url } : null;
        })
        .filter(Boolean)
    : [];

  const normalizedGender = resolveDocGender(doc);
  const loc = preResolvedLocation || resolveLocationFromLegacyFields(doc);

  const city = cleanString(loc.city || personal.city);
  const district = cleanString(loc.districtName || personal.district);
  const state = cleanString(loc.stateName || personal.state);

  const religion = cleanString(personal.religion);
  const caste = cleanString(personal.caste || personal.community);
  const height = cleanString(personal.height);
  const maritalStatus = cleanString(personal.maritalStatus);
  const motherTongue = cleanString(personal.motherTongue);
  const languagesKnown = Array.isArray(personal.languagesKnown)
    ? personal.languagesKnown.map(cleanString).filter(Boolean)
    : [];
  const occupation = cleanString(education.occupation);
  const occupationType = cleanString(education.occupationType);

  return {
    _id: doc._id,
    shortId: doc.shortId,
    templateId: cleanString(doc.templateId) || 'default',
    photoURL: primaryPhoto,
    photos: publicPhotos.length > 0 ? publicPhotos : primaryPhoto ? [{ url: primaryPhoto }] : [],
    location: {
      countryCode: 'IN',
      ...(loc.stateCode ? { stateCode: loc.stateCode } : {}),
      ...(state ? { stateName: state } : {}),
      ...(loc.districtCode ? { districtCode: loc.districtCode } : {}),
      ...(district ? { districtName: district } : {}),
      ...(city ? { city } : {}),
    },
    personalInfo: {
      fullName: cleanString(personal.fullName),
      age: computedAge,
      ...(normalizedGender ? { gender: normalizedGender } : {}),
      ...(city ? { city } : {}),
      ...(district ? { district } : {}),
      ...(state ? { state } : {}),
      ...(religion && !PLACEHOLDER_TEXT_RE.test(religion) ? { religion } : {}),
      ...(caste && !PLACEHOLDER_TEXT_RE.test(caste) ? { caste } : {}),
      ...(height ? { height } : {}),
      ...(maritalStatus ? { maritalStatus } : {}),
      ...(motherTongue ? { motherTongue } : {}),
      ...(languagesKnown.length > 0 ? { languagesKnown } : {}),
    },
    educationInfo: {
      highestQualification: cleanString(education.highestQualification),
      ...(occupation ? { occupation } : {}),
      ...(occupationType ? { occupationType } : {}),
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Strict explicit allowlist serializer for unauthenticated/non-owner GET /api/biodata/:id/preview.
 * Strictly excludes phone, WhatsApp, email, contactName, exact DOB, exact address,
 * familyInfo (incl. familyIncome), personal income, health/disability, smoking/drinking,
 * employer/workLocation/college, restricted partner preferences, and internal IDs/publicIds.
 */
function toPublicPreviewProfile(doc) {
  const personal = doc.personalInfo && typeof doc.personalInfo === 'object' ? doc.personalInfo : {};
  const education = doc.educationInfo && typeof doc.educationInfo === 'object' ? doc.educationInfo : {};
  const prefs = doc.preferences && typeof doc.preferences === 'object' ? doc.preferences : {};
  const loc = resolveLocationFromLegacyFields(doc);
  const computedAge = resolveAdultAge(personal);
  const normalizedGender = resolveDocGender(doc);

  const primaryPhoto = extractPrimaryPhotoUrl(doc);
  const publicPhotos = Array.isArray(doc.photos)
    ? doc.photos
        .map((p) => {
          const url = typeof p === 'string' ? cleanString(p) : cleanString(p?.url);
          return url && !INVALID_PHOTO_RE.test(url) ? { url } : null;
        })
        .filter(Boolean)
    : [];

  const pick = (val) => {
    const s = cleanString(val);
    return s && !PLACEHOLDER_TEXT_RE.test(s) ? s : '';
  };

  const languagesKnown = Array.isArray(personal.languagesKnown)
    ? personal.languagesKnown.map(cleanString).filter(Boolean)
    : [];
  const hobbies = Array.isArray(prefs.hobbies)
    ? prefs.hobbies.map(cleanString).filter(Boolean)
    : [];

  const city = cleanString(loc.city || personal.city);
  const district = cleanString(loc.districtName || personal.district);
  const state = cleanString(loc.stateName || personal.state);

  return {
    _id: doc._id,
    shortId: doc.shortId,
    isPublic: Boolean(doc.isPublic),
    templateId: cleanString(doc.templateId) || 'default',
    photoURL: primaryPhoto,
    photos: publicPhotos.length > 0 ? publicPhotos : primaryPhoto ? [{ url: primaryPhoto }] : [],
    location: {
      countryCode: 'IN',
      ...(loc.stateCode ? { stateCode: loc.stateCode } : {}),
      ...(state ? { stateName: state } : {}),
      ...(loc.districtCode ? { districtCode: loc.districtCode } : {}),
      ...(district ? { districtName: district } : {}),
      ...(city ? { city } : {}),
    },
    personalInfo: {
      fullName: cleanString(personal.fullName),
      ...(computedAge !== null ? { age: computedAge } : {}),
      ...(normalizedGender ? { gender: normalizedGender } : {}),
      ...(city ? { city } : {}),
      ...(district ? { district } : {}),
      ...(state ? { state } : {}),
      ...(pick(personal.height) ? { height: pick(personal.height) } : {}),
      ...(pick(personal.maritalStatus) ? { maritalStatus: pick(personal.maritalStatus) } : {}),
      ...(pick(personal.religion) ? { religion: pick(personal.religion) } : {}),
      ...(pick(personal.caste || personal.community) ? { caste: pick(personal.caste || personal.community) } : {}),
      ...(pick(personal.gotra) ? { gotra: pick(personal.gotra) } : {}),
      ...(pick(personal.zodiac) ? { zodiac: pick(personal.zodiac) } : {}),
      ...(pick(personal.complexion) ? { complexion: pick(personal.complexion) } : {}),
      ...(pick(personal.motherTongue) ? { motherTongue: pick(personal.motherTongue) } : {}),
      ...(pick(personal.manglikStatus) ? { manglikStatus: pick(personal.manglikStatus) } : {}),
      ...(pick(personal.dietPreference) ? { dietPreference: pick(personal.dietPreference) } : {}),
      ...(pick(personal.profileCreatedBy) ? { profileCreatedBy: pick(personal.profileCreatedBy) } : {}),
      ...(languagesKnown.length > 0 ? { languagesKnown } : {}),
    },
    educationInfo: {
      highestQualification: cleanString(education.highestQualification),
      ...(pick(education.occupation) ? { occupation: pick(education.occupation) } : {}),
      ...(pick(education.occupationType) ? { occupationType: pick(education.occupationType) } : {}),
    },
    preferences: {
      ...(cleanString(prefs.aboutMe) ? { aboutMe: cleanString(prefs.aboutMe) } : {}),
      ...(cleanString(prefs.bio) ? { bio: cleanString(prefs.bio) } : {}),
      ...(hobbies.length > 0 ? { hobbies } : {}),
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

module.exports = {
  calculateAgeFromDob,
  resolveAdultAge,
  isMeaningfulText,
  isValidEducationText,
  isValidPhotoUrl,
  evaluateExploreEligibility,
  normalizeGenderValue,
  resolveDocGender,
  toPublicExploreProfile,
  toPublicPreviewProfile,
};
