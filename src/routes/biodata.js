const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const Biodata = require('../models/Biodata');
const User = require('../models/User');
const BiodataRequest = require('../models/BiodataRequest');
const { protect } = require('../middleware/auth');
const { upload, cloudinary } = require('../config/cloudinary');
const { getPublicExploreProfiles } = require('../services/exploreService');
const {
  evaluateExploreEligibility,
  isValidEducationText,
  normalizeGenderValue,
  resolveDocGender,
  toPublicPreviewProfile,
} = require('../services/biodataEligibility');
const {
  getStates,
  getDistrictsByState,
  getStateByNameOrCode,
  findDistrictInState,
  validateStateDistrict,
  DATASET_META,
} = require('../services/indiaLocationService');
const {
  findOrCreateCommunity,
  resolveCommunityAlias,
  validateCommunityName,
} = require('../services/communityService');

// Rate limiter for new user-submitted community creations per user
const communitySubmitBuckets = new Map();
const COMMUNITY_WINDOW_MS = 15 * 60 * 1000;
const MAX_NEW_COMMUNITIES_PER_WINDOW = process.env.NODE_ENV === 'production' ? 5 : 50;

function checkNewCommunityRateLimit(userId) {
  const key = String(userId || 'anon');
  const now = Date.now();
  const recent = (communitySubmitBuckets.get(key) || []).filter(
    (ts) => now - ts < COMMUNITY_WINDOW_MS
  );
  if (recent.length >= MAX_NEW_COMMUNITIES_PER_WINDOW) {
    communitySubmitBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  communitySubmitBuckets.set(key, recent);
  return true;
}

const normalizeAndValidateLocation = (rawLocation = {}, rawPersonalInfo = {}) => {
  const loc = rawLocation && typeof rawLocation === 'object' ? rawLocation : {};
  const personal = rawPersonalInfo && typeof rawPersonalInfo === 'object' ? rawPersonalInfo : {};

  let stateCode = typeof loc.stateCode === 'string' ? loc.stateCode.trim() : '';
  let districtCode = typeof loc.districtCode === 'string' ? loc.districtCode.trim() : '';
  const stateNameInput = typeof (loc.stateName || personal.state) === 'string'
    ? String(loc.stateName || personal.state).trim()
    : '';
  const districtNameInput = typeof (loc.districtName || personal.district) === 'string'
    ? String(loc.districtName || personal.district).trim()
    : '';
  const city = typeof (loc.city !== undefined ? loc.city : personal.city) === 'string'
    ? String(loc.city !== undefined ? loc.city : personal.city).trim()
    : '';

  if (stateCode || districtCode) {
    const check = validateStateDistrict(stateCode, districtCode);
    if (!check.valid) {
      return { valid: false, reason: check.reason };
    }
    return {
      valid: true,
      location: {
        countryCode: 'IN',
        stateCode: check.state?.code || '',
        stateName: check.state?.name || '',
        districtCode: check.district?.code || '',
        districtName: check.district?.name || '',
        city,
      },
    };
  }

  let matchedState = stateNameInput ? getStateByNameOrCode(stateNameInput) : null;
  let matchedDistrict = null;
  if (matchedState && districtNameInput) {
    matchedDistrict = findDistrictInState(districtNameInput, matchedState.code);
  }

  return {
    valid: true,
    location: {
      countryCode: 'IN',
      stateCode: matchedState?.code || '',
      stateName: matchedState?.name || stateNameInput,
      districtCode: matchedDistrict?.code || '',
      districtName: matchedDistrict?.name || districtNameInput,
      city,
    },
  };
};

const router = express.Router();

/**
 * Auto-assigns and persists a unique shortId for legacy records missing one.
 */
const ensureDocumentShortId = async (doc) => {
  if (!doc || doc.shortId) return doc;
  try {
    let candidate = doc._id ? doc._id.toString().substring(0, 8).toLowerCase() : null;
    if (candidate) {
      const exists = await Biodata.findOne({ shortId: candidate, _id: { $ne: doc._id } });
      if (exists) {
        candidate = crypto.randomBytes(4).toString('hex').toLowerCase();
      }
    } else {
      candidate = crypto.randomBytes(4).toString('hex').toLowerCase();
    }
    await Biodata.updateOne({ _id: doc._id }, { $set: { shortId: candidate } });
    doc.shortId = candidate;
  } catch (err) {
    console.error('[Biodata] Failed to auto-assign shortId:', err.message);
  }
  return doc;
};

/**
 * Resolves a biodata profile by:
 * 1. 24-character hex MongoDB ObjectId (e.g. 6af4031c256ffa30ce7307ae)
 * 2. Dedicated indexed shortId (e.g. 6af4031c)
 * 3. Human-readable slug (e.g. rahul-kumar-28-6af4031c or rahul-kumar-28-6af4031c256ffa30ce7307ae)
 * 4. Backward-compatible range query on _id for legacy unmigrated records
 */
const findBiodataByIdOrSlug = async (identifier, projection = null) => {
  if (!identifier || typeof identifier !== 'string') return null;
  const raw = identifier.trim();

  // 1. Direct 24-character ObjectId lookup
  if (mongoose.Types.ObjectId.isValid(raw) && raw.length === 24) {
    const doc = await Biodata.findById(raw).select(projection);
    if (doc) return ensureDocumentShortId(doc);
  }

  // 2. Direct unique shortId lookup (e.g. "6af4031c")
  const byShortId = await Biodata.findOne({ shortId: raw.toLowerCase() }).select(projection);
  if (byShortId) return ensureDocumentShortId(byShortId);

  // 3. Extract trailing identifier from slug:
  // 3a. Check for 24-character hex at end of slug (e.g. ...-6af4031c256ffa30ce7307ae)
  const match24 = raw.match(/(?:^|-)([a-f0-9]{24})$/i);
  if (match24) {
    const doc = await Biodata.findById(match24[1]).select(projection);
    if (doc) return ensureDocumentShortId(doc);
  }

  // 3b. Check for shortId at end of slug (e.g. rahul-kumar-28-6af4031c)
  const matchShort = raw.match(/(?:^|-)([a-z0-9]{6,12})$/i);
  if (matchShort) {
    const shortCandidate = matchShort[1].toLowerCase();
    const doc = await Biodata.findOne({ shortId: shortCandidate }).select(projection);
    if (doc) return ensureDocumentShortId(doc);

    // Legacy unmigrated record fallback: range query on _id for 8-char hex
    if (/^[a-f0-9]{8}$/i.test(shortCandidate)) {
      try {
        const minId = new mongoose.Types.ObjectId(shortCandidate + '0000000000000000');
        const maxId = new mongoose.Types.ObjectId(shortCandidate + 'ffffffffffffffff');
        const legacyDoc = await Biodata.findOne({ _id: { $gte: minId, $lte: maxId } }).select(projection);
        if (legacyDoc) return ensureDocumentShortId(legacyDoc);
      } catch (rangeErr) {
        // Ignore invalid ObjectId cast
      }
    }
  }

  return null;
};

// ─────────────────────────────────────────────────────────────────────────────
// IMPORTANT: Specific named routes MUST come before parameterised /:id routes.
// Otherwise Express matches e.g. "/user/me" as /:id = "user" and returns 404.
// ─────────────────────────────────────────────────────────────────────────────

// ── POST /api/biodata/upload-photo ─ must be before /:id routes
router.post('/upload-photo', protect, (req, res, next) => {
  upload.single('photo')(req, res, (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Image must be 5 MB or smaller.'
          : err.message || 'Image upload failed';
      return res.status(400).json({ message: msg });
    }
    return next();
  });
}, (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'No file uploaded' });
  }
  return res.json({
    photoURL: req.file.path || req.file.secure_url,
    photoPublicId: req.file.filename || req.file.public_id,
  });
});

// ── GET /api/biodata/locations/states ─ authoritative LGD states & union territories
router.get('/locations/states', (req, res) => {
  res.json({ states: getStates(), meta: DATASET_META });
});

// ── GET /api/biodata/locations/districts/:stateCode ─ dependent districts for a state
router.get('/locations/districts/:stateCode', (req, res) => {
  const state = getStateByNameOrCode(req.params.stateCode);
  if (!state) {
    return res.status(400).json({ message: 'Invalid Indian state or union territory selected.' });
  }
  return res.json({
    state,
    districts: getDistrictsByState(state.code),
  });
});

// ── GET /api/biodata/public ─ public listing with server-side eligibility, pagination & filtering
// Private contact details, exact DOB, familyInfo, and internal IDs are strictly excluded via allowlist
router.get('/public', async (req, res) => {
  try {
    const payload = await getPublicExploreProfiles(req.query);
    res.json(payload);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ message: err.message });
    }
    console.error('[Biodata] public list error:', err.message);
    res.status(500).json({ message: 'Failed to fetch public biodatas' });
  }
});

// ── POST /api/biodata/public/search ─ privacy-safe search endpoint (keeps sensitive filters out of URL/logs)
router.post('/public/search', async (req, res) => {
  try {
    const payload = await getPublicExploreProfiles(req.body || {});
    res.json(payload);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ message: err.message });
    }
    console.error('[Biodata] public search error:', err.message);
    res.status(500).json({ message: 'Failed to search public biodatas' });
  }
});

// ── GET /api/biodata/user/me ─ current user's biodatas (auth required)
router.get('/user/me', protect, async (req, res) => {
  try {
    const docs = await Biodata.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
    const enriched = docs.map((doc) => ({
      ...doc,
      exploreStatus: {
        ...evaluateExploreEligibility(doc, {
          ownerDisabled: Boolean(req.user?.isDisabled || req.user?.isActive === false),
        }),
        missingGender: !resolveDocGender(doc),
      },
    }));
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch your biodatas' });
  }
});

// ── GET /api/biodata/user/:id/private ─ single owned biodata (auth required)
router.get('/user/:id/private', protect, async (req, res) => {
  try {
    const biodata = await Biodata.findById(req.params.id);
    if (!biodata) return res.status(404).json({ message: 'Biodata not found' });
    if (biodata.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' });
    }
    res.json(biodata);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Not found' });
    res.status(500).json({ message: 'Server error' });
  }
});

// ── GET /api/biodata/:id/preview ─ public profile preview via explicit allowlist
router.get('/:id/preview', async (req, res) => {
  try {
    const biodata = await findBiodataByIdOrSlug(req.params.id);
    if (!biodata || biodata.isDeleted === true) {
      return res.status(404).json({ message: 'Biodata not found' });
    }

    if (!biodata.isPublic || biodata.isBlocked === true) {
      return res.status(403).json({ message: 'This biodata is private' });
    }

    const owner = biodata.userId
      ? await User.findById(biodata.userId).select('isDisabled isActive').lean()
      : null;
    if (owner && (owner.isDisabled || owner.isActive === false)) {
      return res.status(403).json({ message: 'This biodata is currently unavailable' });
    }

    const rawDoc = biodata.toObject ? biodata.toObject() : biodata;
    res.json(toPublicPreviewProfile(rawDoc));
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Biodata not found' });
    res.status(500).json({ message: 'Server error' });
  }
});

// ── GET /api/biodata/:id ─ full profile (authorization required: owner, admin, or accepted requester)
router.get('/:id', async (req, res) => {
  try {
    const biodata = await findBiodataByIdOrSlug(req.params.id);
    if (!biodata) return res.status(404).json({ message: 'Biodata not found' });

    // Authentication check: token required
    let token;
    if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    } else if (req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ message: 'Authentication required to view private biodata' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ message: 'Not authorized, token invalid' });
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ message: 'User not found' });
    }

    if (user.isDisabled || user.isActive === false) {
      return res.status(403).json({ message: 'Account is disabled. Please contact support.' });
    }

    // Owner or admin has immediate full access
    const isOwner = biodata.userId.toString() === user._id.toString();
    const isAdmin = user.role === 'admin';

    if (isOwner || isAdmin) {
      return res.json(biodata);
    }

    // For non-owner, verify biodata is marked public
    if (!biodata.isPublic) {
      return res.status(403).json({ message: 'This biodata is private' });
    }

    // Check database for approved access request
    const accessRequest = await BiodataRequest.findOne({
      biodataId: biodata._id,
      requesterId: user._id,
    });

    if (!accessRequest || accessRequest.status !== 'ACCEPTED') {
      const reqStatus = accessRequest ? accessRequest.status : 'NONE';
      return res.status(403).json({
        message:
          reqStatus === 'PENDING'
            ? 'Access request is pending approval'
            : reqStatus === 'REJECTED'
            ? 'Access request was rejected'
            : 'Access request required',
        status: reqStatus,
      });
    }

    // Verified approved request: grant full biodata access
    res.json(biodata);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Biodata not found' });
    res.status(500).json({ message: 'Server error' });
  }
});

// ── POST /api/biodata ─ create new biodata (auth required)
router.post('/', protect, async (req, res) => {
  try {
    const {
      personalInfo = {},
      educationInfo,
      familyInfo,
      preferences,
      location,
      isPublic,
      photoURL,
      photoPublicId,
      photos,
      templateId,
    } = req.body;

    if (!personalInfo?.fullName || !personalInfo.fullName.trim()) {
      return res.status(400).json({ message: 'Full name is required' });
    }
    if (personalInfo.caste !== undefined) {
      const trimmedCaste = String(personalInfo.caste || '').trim();
      if (!trimmedCaste) {
        personalInfo.caste = '';
      } else {
        const commCheck = validateCommunityName(trimmedCaste);
        if (!commCheck.valid) {
          return res.status(400).json({ message: commCheck.reason });
        }
        const existingAlias = await resolveCommunityAlias(commCheck.displayName);
        if (!existingAlias && isPublic === true && !checkNewCommunityRateLimit(req.user._id)) {
          return res.status(429).json({
            message: 'Too many new community submissions in a short period. Please try again later.',
          });
        }
        const commRes = await findOrCreateCommunity(commCheck.displayName, {
          source: 'user_submitted',
          isPublic: isPublic === true,
        });
        personalInfo.caste = commRes.canonicalName || commCheck.displayName;
      }
    }
    if (personalInfo.gender !== undefined) {
      const rawG = String(personalInfo.gender || '').trim();
      if (!rawG) {
        personalInfo.gender = '';
      } else {
        const normalizedGender = normalizeGenderValue(rawG);
        if (!normalizedGender) {
          return res.status(400).json({ message: 'Gender must be male or female.' });
        }
        personalInfo.gender = normalizedGender;
      }
    }

    const locCheck = normalizeAndValidateLocation(location, personalInfo);
    if (!locCheck.valid) {
      return res.status(400).json({ message: locCheck.reason });
    }
    const normalizedLocation = locCheck.location;
    if (normalizedLocation.stateName) personalInfo.state = normalizedLocation.stateName;
    if (normalizedLocation.districtName) personalInfo.district = normalizedLocation.districtName;
    if (normalizedLocation.city) personalInfo.city = normalizedLocation.city;

    if (!educationInfo?.highestQualification || !isValidEducationText(educationInfo.highestQualification)) {
      return res.status(400).json({
        message: 'Please provide a valid education qualification (e.g. 10th, 12th, BA, B.Tech, MBA)',
      });
    }
    if (!preferences?.contactName || !String(preferences.contactName).trim() || !preferences?.contactPhone || !String(preferences.contactPhone).trim()) {
      return res.status(400).json({ message: 'Contact name and phone are required' });
    }
    const cleanPhone = String(preferences.contactPhone).replace(/[\s\-()]/g, '');
    if (!/^(?:\+?91|0)?[6-9]\d{9}$/.test(cleanPhone) && !/^\+?\d{7,15}$/.test(cleanPhone)) {
      return res.status(400).json({ message: 'Please provide a valid contact phone number' });
    }

    if (personalInfo?.dob) {
      const birth = new Date(personalInfo.dob);
      if (isNaN(birth.getTime()) || birth > new Date()) {
        return res.status(400).json({ message: 'Please provide a valid date of birth' });
      }
      const today = new Date();
      let age = today.getFullYear() - birth.getFullYear();
      const m = today.getMonth() - birth.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
      if (age < 18 || age > 100) {
        return res.status(400).json({ message: 'Candidate age must be between 18 and 100 years' });
      }
    }

    const ALLOWED_TEMPLATES = new Set([
      // Existing 5 official templates
      'default', 'royal-gold', 'elegant-minimal', 'floral-wedding', 'modern-premium',
      // 9 new official templates (total = 14)
      'royal-ivory', 'indigo', 'gulmohar', 'madhubani', 'rose-elegance',
      'emerald-arch', 'graphite', 'kamal', 'sage',
      // Legacy camelCase / historical aliases preserved for backward compatibility
      'RoyalMaharaja', 'ModernMinimal', 'FloralWedding', 'PremiumDark',
      'TraditionalIndian', 'RoyalBlueDiamond', 'RoyalTexture', 'GaneshRoyal', 'ModernPro', 'OmClassic',
    ]);
    const safeTemplateId = typeof templateId === 'string' && ALLOWED_TEMPLATES.has(templateId.trim())
      ? templateId.trim()
      : 'default';

    const biodata = await Biodata.create({
      userId: req.user._id,
      personalInfo,
      educationInfo,
      familyInfo,
      preferences,
      location: normalizedLocation,
      isPublic: isPublic === true,
      templateId: safeTemplateId,
      photoURL: typeof photoURL === 'string' ? photoURL : '',
      photoPublicId: typeof photoPublicId === 'string' ? photoPublicId : '',
      photos: Array.isArray(photos) ? photos.slice(0, 4) : [],
    });

    res.status(201).json(biodata);
  } catch (err) {
    console.error('[Biodata] create error:', err.message);
    res.status(500).json({ message: 'Failed to create biodata. Please try again.' });
  }
});

// ── PATCH /api/biodata/:id ─ update (auth + ownership required)
router.patch('/:id', protect, async (req, res) => {
  try {
    const biodata = await Biodata.findById(req.params.id);
    if (!biodata) return res.status(404).json({ message: 'Biodata not found' });
    if (biodata.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const ALLOWED_PATCH_FIELDS = [
      'personalInfo',
      'educationInfo',
      'familyInfo',
      'preferences',
      'location',
      'isPublic',
      'photoURL',
      'photoPublicId',
      'photos',
      'templateId',
    ];
    const SUBDOC_KEYS = ['personalInfo', 'educationInfo', 'familyInfo', 'preferences', 'location'];
    const safeUpdate = {};
    for (const key of ALLOWED_PATCH_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(req.body, key)) continue;
      if (
        SUBDOC_KEYS.includes(key) &&
        req.body[key] &&
        typeof req.body[key] === 'object' &&
        !Array.isArray(req.body[key])
      ) {
        const existingSub =
          biodata[key]?.toObject ? biodata[key].toObject() : biodata[key] || {};
        safeUpdate[key] = { ...existingSub, ...req.body[key] };
      } else {
        safeUpdate[key] = req.body[key];
      }
    }

    if (safeUpdate.templateId !== undefined) {
      const ALLOWED_PATCH_TEMPLATES = new Set([
        'default', 'royal-gold', 'elegant-minimal', 'floral-wedding', 'modern-premium',
        'royal-ivory', 'indigo', 'gulmohar', 'madhubani', 'rose-elegance',
        'emerald-arch', 'graphite', 'kamal', 'sage',
        'RoyalMaharaja', 'ModernMinimal', 'FloralWedding', 'PremiumDark',
        'TraditionalIndian', 'RoyalBlueDiamond', 'RoyalTexture', 'GaneshRoyal', 'ModernPro', 'OmClassic',
      ]);
      const tid = typeof safeUpdate.templateId === 'string' ? safeUpdate.templateId.trim() : '';
      if (!ALLOWED_PATCH_TEMPLATES.has(tid)) {
        delete safeUpdate.templateId;
      } else {
        safeUpdate.templateId = tid;
      }
    }

    // Caste is optional; validate & auto-register valid publicly disclosed communities
    if (safeUpdate.personalInfo && safeUpdate.personalInfo.caste !== undefined) {
      const trimmedCaste = String(safeUpdate.personalInfo.caste || '').trim();
      if (!trimmedCaste) {
        safeUpdate.personalInfo.caste = '';
      } else {
        const commCheck = validateCommunityName(trimmedCaste);
        if (!commCheck.valid) {
          return res.status(400).json({ message: commCheck.reason });
        }
        safeUpdate.personalInfo.caste = commCheck.displayName;
      }
    }

    const resultingCaste =
      safeUpdate.personalInfo?.caste !== undefined
        ? safeUpdate.personalInfo.caste
        : String(biodata.personalInfo?.caste || '').trim();
    const resultingIsPublic =
      safeUpdate.isPublic !== undefined ? safeUpdate.isPublic === true : biodata.isPublic === true;

    if (
      resultingCaste &&
      (safeUpdate.personalInfo?.caste !== undefined || safeUpdate.isPublic === true)
    ) {
      const commCheck = validateCommunityName(resultingCaste);
      if (commCheck.valid) {
        const existingAlias = await resolveCommunityAlias(commCheck.displayName);
        if (!existingAlias && resultingIsPublic && !checkNewCommunityRateLimit(req.user._id)) {
          return res.status(429).json({
            message: 'Too many new community submissions in a short period. Please try again later.',
          });
        }
        const commRes = await findOrCreateCommunity(commCheck.displayName, {
          source: 'user_submitted',
          isPublic: resultingIsPublic,
        });
        if (safeUpdate.personalInfo && commRes.canonicalName) {
          safeUpdate.personalInfo.caste = commRes.canonicalName;
        }
      }
    }
    if (safeUpdate.personalInfo && safeUpdate.personalInfo.gender !== undefined) {
      const rawG = String(safeUpdate.personalInfo.gender || '').trim();
      if (!rawG) {
        safeUpdate.personalInfo.gender = '';
      } else {
        const normalizedGender = normalizeGenderValue(rawG);
        if (!normalizedGender) {
          return res.status(400).json({ message: 'Gender must be male or female.' });
        }
        safeUpdate.personalInfo.gender = normalizedGender;
      }
    }

    if (safeUpdate.location !== undefined || safeUpdate.personalInfo !== undefined) {
      const existingLoc = biodata.location?.toObject ? biodata.location.toObject() : biodata.location || {};
      const existingPersonal = biodata.personalInfo?.toObject ? biodata.personalInfo.toObject() : biodata.personalInfo || {};
      const rawLocBody = req.body.location && typeof req.body.location === 'object' ? req.body.location : {};
      const rawPersonalBody = req.body.personalInfo && typeof req.body.personalInfo === 'object' ? req.body.personalInfo : {};

      const mergedLocationInput = { ...existingLoc, ...rawLocBody };
      const mergedPersonalInput = { ...existingPersonal, ...(safeUpdate.personalInfo || {}) };

      // Honor explicit clearing of location/city from either `location` or `personalInfo`
      const explicitCityInPersonal = Object.prototype.hasOwnProperty.call(rawPersonalBody, 'city');
      const explicitCityInLocation = Object.prototype.hasOwnProperty.call(rawLocBody, 'city');
      if (explicitCityInPersonal && !explicitCityInLocation) {
        mergedLocationInput.city = String(rawPersonalBody.city ?? '').trim();
      } else if (explicitCityInLocation) {
        mergedLocationInput.city = String(rawLocBody.city ?? '').trim();
      }

      const explicitStateClear =
        (Object.prototype.hasOwnProperty.call(rawLocBody, 'stateCode') && String(rawLocBody.stateCode ?? '').trim() === '' && !String(rawLocBody.stateName ?? '').trim()) ||
        (!Object.prototype.hasOwnProperty.call(rawLocBody, 'stateCode') && Object.prototype.hasOwnProperty.call(rawPersonalBody, 'state') && String(rawPersonalBody.state ?? '').trim() === '');
      const explicitDistrictClear =
        (Object.prototype.hasOwnProperty.call(rawLocBody, 'districtCode') && String(rawLocBody.districtCode ?? '').trim() === '' && !String(rawLocBody.districtName ?? '').trim()) ||
        (!Object.prototype.hasOwnProperty.call(rawLocBody, 'districtCode') && Object.prototype.hasOwnProperty.call(rawPersonalBody, 'district') && String(rawPersonalBody.district ?? '').trim() === '');

      if (explicitStateClear) {
        mergedLocationInput.stateCode = '';
        mergedLocationInput.stateName = '';
        mergedLocationInput.districtCode = '';
        mergedLocationInput.districtName = '';
        mergedPersonalInput.state = '';
        mergedPersonalInput.district = '';
      } else if (explicitDistrictClear) {
        mergedLocationInput.districtCode = '';
        mergedLocationInput.districtName = '';
        mergedPersonalInput.district = '';
      }

      // If caller updated personalInfo.state/district without sending location codes, re-resolve from text
      if (!explicitStateClear && Object.prototype.hasOwnProperty.call(rawPersonalBody, 'state') && !Object.prototype.hasOwnProperty.call(rawLocBody, 'stateCode')) {
        mergedLocationInput.stateCode = '';
        mergedLocationInput.stateName = String(rawPersonalBody.state ?? '').trim();
        if (!Object.prototype.hasOwnProperty.call(rawPersonalBody, 'district')) {
          mergedLocationInput.districtCode = '';
          mergedLocationInput.districtName = '';
        }
      }
      if (!explicitDistrictClear && Object.prototype.hasOwnProperty.call(rawPersonalBody, 'district') && !Object.prototype.hasOwnProperty.call(rawLocBody, 'districtCode')) {
        mergedLocationInput.districtCode = '';
        mergedLocationInput.districtName = String(rawPersonalBody.district ?? '').trim();
      }

      const locCheck = normalizeAndValidateLocation(mergedLocationInput, mergedPersonalInput);
      if (!locCheck.valid) {
        return res.status(400).json({ message: locCheck.reason });
      }
      safeUpdate.location = locCheck.location;
      if (safeUpdate.personalInfo) {
        if (locCheck.location.stateName || explicitStateClear) {
          safeUpdate.personalInfo.state = locCheck.location.stateName;
        }
        if (locCheck.location.districtName || explicitDistrictClear || explicitStateClear) {
          safeUpdate.personalInfo.district = locCheck.location.districtName;
        }
        if (explicitCityInPersonal || explicitCityInLocation || locCheck.location.city !== '') {
          safeUpdate.personalInfo.city = locCheck.location.city;
        }
      } else if (explicitStateClear || explicitDistrictClear || explicitCityInLocation) {
        safeUpdate.personalInfo = { ...existingPersonal };
        if (explicitStateClear) {
          safeUpdate.personalInfo.state = '';
          safeUpdate.personalInfo.district = '';
        } else if (explicitDistrictClear) {
          safeUpdate.personalInfo.district = '';
        }
        if (explicitCityInLocation) {
          safeUpdate.personalInfo.city = locCheck.location.city;
        }
      }
    }

    // Validate DOB only when explicitly changed and non-empty
    if (
      req.body.personalInfo &&
      Object.prototype.hasOwnProperty.call(req.body.personalInfo, 'dob') &&
      req.body.personalInfo.dob
    ) {
      const birth = new Date(req.body.personalInfo.dob);
      if (isNaN(birth.getTime()) || birth > new Date()) {
        return res.status(400).json({ message: 'Please provide a valid date of birth' });
      }
      const today = new Date();
      let age = today.getFullYear() - birth.getFullYear();
      const m = today.getMonth() - birth.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
      if (age < 18 || age > 100) {
        return res.status(400).json({ message: 'Candidate age must be between 18 and 100 years' });
      }
    }

    // Validate contactPhone only when explicitly updated and non-empty
    if (
      req.body.preferences &&
      Object.prototype.hasOwnProperty.call(req.body.preferences, 'contactPhone') &&
      String(req.body.preferences.contactPhone || '').trim()
    ) {
      const cleanPhone = String(req.body.preferences.contactPhone).replace(/[\s\-()]/g, '');
      if (!/^(?:\+?91|0)?[6-9]\d{9}$/.test(cleanPhone) && !/^\+?\d{7,15}$/.test(cleanPhone)) {
        return res.status(400).json({ message: 'Please provide a valid contact phone number' });
      }
    }

    // Validate qualification when updated
    if (
      safeUpdate.educationInfo &&
      safeUpdate.educationInfo.highestQualification !== undefined &&
      !isValidEducationText(safeUpdate.educationInfo.highestQualification)
    ) {
      return res.status(400).json({
        message: 'Please provide a valid education qualification (e.g. 10th, 12th, BA, B.Tech, MBA)',
      });
    }

    const updated = await Biodata.findByIdAndUpdate(
      req.params.id,
      { $set: safeUpdate },
      { returnDocument: 'after', runValidators: true }
    );
    res.json(updated);
  } catch (err) {
    console.error('[Biodata] update error:', err.message);
    if (err.name === 'CastError') return res.status(404).json({ message: 'Not found' });
    res.status(500).json({ message: 'Failed to update biodata. Please try again.' });
  }
});

// ── DELETE /api/biodata/:id ─ delete (auth + ownership required)
router.delete('/:id', protect, async (req, res) => {
  try {
    const biodata = await Biodata.findById(req.params.id);
    if (!biodata) return res.status(404).json({ message: 'Biodata not found' });
    if (biodata.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (biodata.photoPublicId) {
      try {
        await cloudinary.uploader.destroy(biodata.photoPublicId);
      } catch (cloudErr) {
        console.warn('[Cloudinary] photo delete failed:', cloudErr.message);
      }
    }

    await biodata.deleteOne();
    res.json({ message: 'Biodata deleted successfully' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Not found' });
    res.status(500).json({ message: 'Failed to delete biodata' });
  }
});

module.exports = router;
module.exports.findBiodataByIdOrSlug = findBiodataByIdOrSlug;
