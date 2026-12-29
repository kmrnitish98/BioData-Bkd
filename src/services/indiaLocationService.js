const locationData = require('../data/indiaLocations.lgd.json');

const STATES = locationData.states || [];
const DISTRICTS = locationData.districts || [];

const stateByCodeMap = new Map();
const stateByNameLowerMap = new Map();
const districtByCodeMap = new Map();
const districtsByStateMap = new Map();

for (const st of STATES) {
  stateByCodeMap.set(st.code, st);
  stateByNameLowerMap.set(st.name.toLowerCase(), st);
  districtsByStateMap.set(st.code, []);
}

for (const dist of DISTRICTS) {
  districtByCodeMap.set(dist.code, dist);
  const bucket = districtsByStateMap.get(dist.stateCode);
  if (bucket) bucket.push(dist);
}

// High-confidence, unambiguous city -> { stateCode, districtCode } lookup for legacy city-only records
const UNAMBIGUOUS_CITY_INDEX = new Map([
  ['patna', { stateCode: '10', districtName: 'Patna' }],
  ['sasaram', { stateCode: '10', districtName: 'Rohtas' }],
  ['dehri', { stateCode: '10', districtName: 'Rohtas' }],
  ['dehri-on-sone', { stateCode: '10', districtName: 'Rohtas' }],
  ['bikramganj', { stateCode: '10', districtName: 'Rohtas' }],
  ['ara', { stateCode: '10', districtName: 'Bhojpur' }],
  ['arrah', { stateCode: '10', districtName: 'Bhojpur' }],
  ['buxar', { stateCode: '10', districtName: 'Buxar' }],
  ['bhabua', { stateCode: '10', districtName: 'Kaimur (Bhabua)' }],
  ['gaya', { stateCode: '10', districtName: 'Gaya' }],
  ['muzaffarpur', { stateCode: '10', districtName: 'Muzaffarpur' }],
  ['bhagalpur', { stateCode: '10', districtName: 'Bhagalpur' }],
  ['darbhanga', { stateCode: '10', districtName: 'Darbhanga' }],
  ['chapra', { stateCode: '10', districtName: 'Saran' }],
  ['chhapra', { stateCode: '10', districtName: 'Saran' }],
  ['siwan', { stateCode: '10', districtName: 'Siwan' }],
  ['gopalganj', { stateCode: '10', districtName: 'Gopalganj' }],
  ['hajipur', { stateCode: '10', districtName: 'Vaishali' }],
  ['begusarai', { stateCode: '10', districtName: 'Begusarai' }],
  ['purnia', { stateCode: '10', districtName: 'Purnia' }],
  ['katihar', { stateCode: '10', districtName: 'Katihar' }],
  ['motihari', { stateCode: '10', districtName: 'Purbi Champaran' }],
  ['bettiah', { stateCode: '10', districtName: 'Pashchim Champaran' }],
  ['saharsa', { stateCode: '10', districtName: 'Saharsa' }],
  ['munger', { stateCode: '10', districtName: 'Munger' }],
  ['bihar sharif', { stateCode: '10', districtName: 'Nalanda' }],
  ['nawada', { stateCode: '10', districtName: 'Nawada' }],
  ['ballia', { stateCode: '9', districtName: 'Ballia' }],
  ['varanasi', { stateCode: '9', districtName: 'Varanasi' }],
  ['banaras', { stateCode: '9', districtName: 'Varanasi' }],
  ['gorakhpur', { stateCode: '9', districtName: 'Gorakhpur' }],
  ['ghazipur', { stateCode: '9', districtName: 'Ghazipur' }],
  ['lucknow', { stateCode: '9', districtName: 'Lucknow' }],
  ['jaunpur', { stateCode: '9', districtName: 'Jaunpur' }],
  ['prayagraj', { stateCode: '9', districtName: 'Prayagraj' }],
  ['allahabad', { stateCode: '9', districtName: 'Prayagraj' }],
  ['kanpur', { stateCode: '9', districtName: 'Kanpur Nagar' }],
  ['agra', { stateCode: '9', districtName: 'Agra' }],
  ['meerut', { stateCode: '9', districtName: 'Meerut' }],
  ['noida', { stateCode: '9', districtName: 'Gautam Buddha Nagar' }],
  ['greater noida', { stateCode: '9', districtName: 'Gautam Buddha Nagar' }],
  ['ayodhya', { stateCode: '9', districtName: 'Ayodhya' }],
  ['mau', { stateCode: '9', districtName: 'Mau' }],
  ['azamgarh', { stateCode: '9', districtName: 'Azamgarh' }],
  ['deoria', { stateCode: '9', districtName: 'Deoria' }],
  ['ranchi', { stateCode: '20', districtName: 'Ranchi' }],
  ['jamshedpur', { stateCode: '20', districtName: 'East Singhbum' }],
  ['dhanbad', { stateCode: '20', districtName: 'Dhanbad' }],
  ['bokaro', { stateCode: '20', districtName: 'Bokaro' }],
  ['hazaribagh', { stateCode: '20', districtName: 'Hazaribagh' }],
  ['deoghar', { stateCode: '20', districtName: 'Deoghar' }],
  ['mumbai', { stateCode: '27', districtName: 'Mumbai' }],
  ['pune', { stateCode: '27', districtName: 'Pune' }],
  ['bengaluru', { stateCode: '29', districtName: 'Bengaluru Urban' }],
  ['bangalore', { stateCode: '29', districtName: 'Bengaluru Urban' }],
  ['kolkata', { stateCode: '19', districtName: 'Kolkata' }],
  ['jaipur', { stateCode: '8', districtName: 'Jaipur' }],
  ['gurugram', { stateCode: '6', districtName: 'Gurugram' }],
  ['gurgaon', { stateCode: '6', districtName: 'Gurugram' }],
  ['delhi', { stateCode: '7', districtName: null }],
  ['new delhi', { stateCode: '7', districtName: 'New Delhi' }],
  ['hyderabad', { stateCode: '36', districtName: 'Hyderabad' }],
  ['hyderabaad', { stateCode: '36', districtName: 'Hyderabad' }],
]);

const clean = (val) => (typeof val === 'string' ? val.trim() : '');

function getStates() {
  return STATES;
}

function getStateByCode(stateCode) {
  const code = clean(String(stateCode || ''));
  return stateByCodeMap.get(code) || null;
}

function getStateByNameOrCode(input) {
  const val = clean(String(input || ''));
  if (!val) return null;
  if (stateByCodeMap.has(val)) return stateByCodeMap.get(val);
  const lower = val.toLowerCase();
  if (stateByNameLowerMap.has(lower)) return stateByNameLowerMap.get(lower);
  if (lower === 'up' || lower === 'u.p.' || lower === 'u.p') return stateByCodeMap.get('9') || null;
  if (lower === 'dl' || lower === 'new delhi') return stateByCodeMap.get('7') || null;
  return null;
}

function getDistrictsByState(stateCodeOrName) {
  const state = getStateByNameOrCode(stateCodeOrName);
  if (!state) return [];
  return districtsByStateMap.get(state.code) || [];
}

function getDistrictByCode(districtCode) {
  const code = clean(String(districtCode || ''));
  return districtByCodeMap.get(code) || null;
}

function findDistrictInState(districtNameOrCode, stateCode) {
  const districts = getDistrictsByState(stateCode);
  const val = clean(String(districtNameOrCode || ''));
  if (!val || districts.length === 0) return null;
  const byCode = districtByCodeMap.get(val);
  if (byCode && byCode.stateCode === String(stateCode)) return byCode;
  const lower = val.toLowerCase();
  return (
    districts.find((d) => d.name.toLowerCase() === lower) ||
    districts.find((d) => d.name.toLowerCase().startsWith(`${lower} (`)) ||
    null
  );
}

/**
 * Validates state & district codes cleanly. Rejects invalid codes or mismatched parent states.
 */
function validateStateDistrict(stateCode, districtCode) {
  const sCode = clean(String(stateCode || ''));
  const dCode = clean(String(districtCode || ''));

  if (!sCode && !dCode) {
    return { valid: true, state: null, district: null };
  }

  if (dCode && !sCode) {
    return { valid: false, reason: 'Please select a valid state before choosing a district.' };
  }

  const state = getStateByCode(sCode);
  if (!state) {
    return { valid: false, reason: 'Invalid Indian state or union territory selected.' };
  }

  if (!dCode) {
    return { valid: true, state, district: null };
  }

  const district = getDistrictByCode(dCode);
  if (!district) {
    return { valid: false, reason: 'Invalid district selected.' };
  }

  if (district.stateCode !== state.code) {
    return { valid: false, reason: 'Selected district does not belong to the chosen state.' };
  }

  return { valid: true, state, district };
}

/**
 * Safely resolves structured location metadata for legacy or partial records
 * without mutating original user strings or guessing ambiguous city names.
 */
function resolveLocationFromLegacyFields(doc = {}) {
  const loc = doc.location && typeof doc.location === 'object' ? doc.location : {};
  const personal = doc.personalInfo && typeof doc.personalInfo === 'object' ? doc.personalInfo : {};

  let state = getStateByNameOrCode(loc.stateCode || loc.stateName || personal.state);
  let district = null;

  if (loc.districtCode) {
    const d = getDistrictByCode(loc.districtCode);
    if (d && (!state || d.stateCode === state.code)) {
      district = d;
      if (!state) state = getStateByCode(d.stateCode);
    }
  }
  if (!district && state && (loc.districtName || personal.district)) {
    district = findDistrictInState(loc.districtName || personal.district, state.code);
  }

  const city = clean(loc.city || personal.city);
  if (!district && city) {
    const lowerCity = city.toLowerCase();
    // Try direct match in known unambiguous cities
    const mapped = UNAMBIGUOUS_CITY_INDEX.get(lowerCity);
    if (mapped && (!state || state.code === mapped.stateCode)) {
      state = getStateByCode(mapped.stateCode);
      if (mapped.districtName) {
        district = findDistrictInState(mapped.districtName, mapped.stateCode);
      }
    } else if (state) {
      // Exact district name match within an explicit state
      district = findDistrictInState(city, state.code);
    }
  }

  return {
    countryCode: 'IN',
    stateCode: state?.code || clean(loc.stateCode),
    stateName: state?.name || clean(loc.stateName || personal.state),
    districtCode: district?.code || clean(loc.districtCode),
    districtName: district?.name || clean(loc.districtName || personal.district),
    city,
  };
}

module.exports = {
  getStates,
  getDistrictsByState,
  getStateByCode,
  getStateByNameOrCode,
  getDistrictByCode,
  findDistrictInState,
  validateStateDistrict,
  resolveLocationFromLegacyFields,
  DATASET_META: {
    source: locationData.source,
    statesCount: STATES.length,
    districtsCount: DISTRICTS.length,
  },
};
