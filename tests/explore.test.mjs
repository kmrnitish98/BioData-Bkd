import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { startIsolatedTestDb } from './helpers/testDb.mjs';

const require = createRequire(import.meta.url);

let testDb = null;
let server = null;
let baseUrl = '';
let User = null;
let Biodata = null;
let isValidEducationText = null;
let evaluateExploreEligibility = null;

let profileSeq = 0;
function makeProfile(userId, overrides = {}) {
  profileSeq += 1;
  return {
    userId,
    shortId: `ex${String(profileSeq).padStart(4, '0')}${crypto.randomBytes(2).toString('hex')}`,
    isPublic: true,
    templateId: 'royal-gold',
    photoURL: 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg',
    photoPublicId: 'secret_public_id_123',
    personalInfo: {
      fullName: 'Rohan Kumar',
      dob: '1997-04-12',
      gender: 'Male',
      city: 'Patna',
      district: 'Patna',
      state: 'Bihar',
      religion: 'Hindu',
      caste: 'Kayastha',
      maritalStatus: 'Never Married',
      ...(overrides.personalInfo || {}),
    },
    educationInfo: {
      highestQualification: 'B.Tech',
      occupation: 'Software Engineer',
      annualIncome: '10–15 LPA',
      ...(overrides.educationInfo || {}),
    },
    familyInfo: {
      fatherName: 'Secret Father Name',
      nativePlace: 'Secret Village Address',
    },
    preferences: {
      contactName: 'Secret Contact',
      contactPhone: '9876543210',
      contactEmail: 'private@example.com',
    },
    ...overrides.top,
  };
}

describe('Explore Eligibility, Filtering, Privacy Allowlist & Pagination (Isolated Local DB)', () => {
  before(async () => {
    process.env.JWT_SECRET = 'aguaa_explore_test_secret_12345';
    testDb = await startIsolatedTestDb('explore');

    User = require('../src/models/User');
    Biodata = require('../src/models/Biodata');
    ({ isValidEducationText, evaluateExploreEligibility } = require('../src/services/biodataEligibility'));

    const app = require('../src/app');
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (testDb) await testDb.stop(server);
  });

  it('validates education strings fairly while rejecting malformed typos like 10tg', () => {
    for (const okEdu of ['10th', '12th', '10th Pass', 'Diploma', 'ITI', 'BA', 'B.Sc', 'B.Com', 'B.Tech', 'M.Tech', 'MBA', 'MA', 'PhD', 'स्नातक', 'Custom Fashion Design']) {
      assert.equal(isValidEducationText(okEdu), true, `Expected valid qualification: ${okEdu}`);
    }
    for (const badEdu of ['', 'N/A', 'none', '10tg', '12ab', 'x', '1234', 'asdf']) {
      assert.equal(isValidEducationText(badEdu), false, `Expected rejected qualification: ${badEdu}`);
    }
  });

  it('enforces eligibility, owner visibility, disabled users, and strict public field allowlist', async () => {
    await Biodata.deleteMany({});
    await User.deleteMany({});

    const activeSignup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Active Owner', mobile: '9876511111', email: 'active@example.com', password: 'Password123!' }),
    });
    assert.equal(activeSignup.status, 201);
    const activeCookie = (activeSignup.headers.get('set-cookie') || '').split(';')[0];
    const activeUser = await User.findOne({ email: 'active@example.com' }).lean();

    const blockedUser = await User.create({
      name: 'Disabled Owner',
      email: 'disabled@example.com',
      password: 'Password123!',
      isDisabled: true,
    });

    // Seed mixed records cleanly directly into DB to mirror legacy + new records
    await Biodata.create([
      // 1. Eligible complete public profile
      makeProfile(activeUser._id, { personalInfo: { fullName: 'Eligible Complete', dob: '1997-04-12', city: 'Patna', state: 'Bihar' } }),
      // 2. Private profile (must remain hidden)
      makeProfile(activeUser._id, { top: { isPublic: false }, personalInfo: { fullName: 'Private Hidden' } }),
      // 3. Missing photo
      makeProfile(activeUser._id, { top: { photoURL: '', photos: [] }, personalInfo: { fullName: 'No Photo' } }),
      // 4. Missing name / placeholder name
      makeProfile(activeUser._id, { personalInfo: { fullName: 'N/A' } }),
      // 5. Missing age / DOB
      makeProfile(activeUser._id, { personalInfo: { fullName: 'No Age', dob: '' } }),
      // 6. Invalid DOB
      makeProfile(activeUser._id, { personalInfo: { fullName: 'Invalid Age', dob: 'not-a-date' } }),
      // 7. Underage DOB
      makeProfile(activeUser._id, { personalInfo: { fullName: 'Underage Minor', dob: '2014-01-01' } }),
      // 8. Missing location
      makeProfile(activeUser._id, { personalInfo: { fullName: 'No Location', city: '', district: '' } }),
      // 9. Malformed education "10tg"
      makeProfile(activeUser._id, { personalInfo: { fullName: 'Bad Edu' }, educationInfo: { highestQualification: '10tg' } }),
      // 10. Blocked / deleted biodatas
      makeProfile(activeUser._id, { top: { isBlocked: true }, personalInfo: { fullName: 'Blocked Bio' } }),
      makeProfile(activeUser._id, { top: { isDeleted: true }, personalInfo: { fullName: 'Deleted Bio' } }),
      // 11. Disabled owner profile
      makeProfile(blockedUser._id, { personalInfo: { fullName: 'Disabled Owner Bio' } }),
      // 12. Eligible with NO optional fields (religion, caste optional)
      makeProfile(activeUser._id, {
        personalInfo: { fullName: 'Optional Omitted', dob: '1996-05-01', city: 'Gaya', state: 'Bihar', religion: '', caste: '', maritalStatus: '' },
        educationInfo: { highestQualification: 'MBA', occupation: '' },
      }),
    ]);

    const pubRes = await fetch(`${baseUrl}/api/biodata/public`).then((r) => r.json());
    assert.equal(pubRes.pagination.total, 2);
    assert.equal(pubRes.totalEligiblePublic, 2);
    const names = pubRes.biodatas.map((b) => b.personalInfo.fullName).sort();
    assert.deepEqual(names, ['Eligible Complete', 'Optional Omitted']);

    // Verify strict allowlist strips DOB, phone, email, familyInfo, photoPublicId, userId
    for (const item of pubRes.biodatas) {
      assert.equal(item.personalInfo.dob, undefined);
      assert.equal(typeof item.personalInfo.age, 'number');
      assert.ok(item.personalInfo.age >= 18);
      assert.equal(item.familyInfo, undefined);
      assert.equal(item.preferences, undefined);
      assert.equal(item.userId, undefined);
      assert.equal(item.photoPublicId, undefined);
    }

    // Owner still accesses all their incomplete/private biodatas with missingFields metadata
    const ownerRes = await fetch(`${baseUrl}/api/biodata/user/me`, { headers: { Cookie: activeCookie } }).then((r) => r.json());
    assert.equal(ownerRes.length, 12);
    const badEduOwnerRow = ownerRes.find((b) => b.personalInfo.fullName === 'Bad Edu');
    assert.equal(badEduOwnerRow.exploreStatus.eligible, false);
    assert.ok(badEduOwnerRow.exploreStatus.missingFields.includes('education'));
  });

  it('supports search (English/Hindi/city/district/state), filters, sorting, and accurate pagination across 0..100 records', async () => {
    await Biodata.deleteMany({});
    const owner = await User.findOne({ email: 'active@example.com' }).lean();

    // 0 profiles check
    let res = await fetch(`${baseUrl}/api/biodata/public`).then((r) => r.json());
    assert.equal(res.pagination.total, 0);
    assert.equal(res.pagination.totalPages, 1);

    // Seed 25 varied profiles + Hindi profile
    const batch = [];
    for (let i = 0; i < 24; i++) {
      const isBride = i % 2 === 0;
      const inBihar = i < 14;
      batch.push(
        makeProfile(owner._id, {
          personalInfo: {
            fullName: isBride ? `Priya Kumari ${i + 1}` : `Amit Kumar ${i + 1}`,
            dob: `${1990 + (i % 10)}-03-10`,
            gender: isBride ? 'Female' : 'Male',
            city: inBihar ? (i % 4 === 0 ? 'Patna' : 'Gaya') : 'Lucknow',
            district: inBihar ? (i % 4 === 0 ? 'Patna' : 'Gaya') : 'Lucknow',
            state: inBihar ? 'Bihar' : 'Uttar Pradesh',
            religion: 'Hindu',
            maritalStatus: i % 5 === 0 ? 'Divorced' : 'Never Married',
          },
          educationInfo: {
            highestQualification: i % 3 === 0 ? 'MBA' : 'B.Tech',
            occupation: i % 3 === 0 ? 'Manager' : 'Engineer',
          },
        })
      );
    }
    batch.push(
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'अंजलि शर्मा',
          dob: '1998-07-20',
          gender: 'Female',
          city: 'वाराणसी',
          district: 'Varanasi',
          state: 'Uttar Pradesh',
          religion: 'Hindu',
        },
        educationInfo: { highestQualification: 'स्नातक', occupation: 'शिक्षिका' },
      })
    );
    await Biodata.insertMany(batch);

    // Page 1 & Page 2 & Page 3 (25 profiles / limit 12 -> 3 pages, 0 duplicates)
    const p1 = await fetch(`${baseUrl}/api/biodata/public?page=1&limit=12&sort=age_asc`).then((r) => r.json());
    const p2 = await fetch(`${baseUrl}/api/biodata/public?page=2&limit=12&sort=age_asc`).then((r) => r.json());
    const p3 = await fetch(`${baseUrl}/api/biodata/public?page=3&limit=12&sort=age_asc`).then((r) => r.json());
    assert.equal(p1.pagination.total, 25);
    assert.equal(p1.pagination.totalPages, 3);
    assert.equal(p1.biodatas.length, 12);
    assert.equal(p2.biodatas.length, 12);
    assert.equal(p3.biodatas.length, 1);

    const uniqueIds = new Set([...p1.biodatas, ...p2.biodatas, ...p3.biodatas].map((b) => String(b._id)));
    assert.equal(uniqueIds.size, 25, 'Zero duplicate IDs across sorted pages');

    // Hindi search & trimmed spaces
    const hindiRes = await fetch(`${baseUrl}/api/biodata/public?search=${encodeURIComponent('  अंजलि  ')}`).then((r) => r.json());
    assert.equal(hindiRes.pagination.total, 1);
    assert.equal(hindiRes.biodatas[0].personalInfo.fullName, 'अंजलि शर्मा');

    // Combined Bride + Bihar + Patna + MBA filter
    const combined = await fetch(
      `${baseUrl}/api/biodata/public?lookingFor=Bride&state=Bihar&city=Patna&education=MBA`
    ).then((r) => r.json());
    assert.ok(combined.biodatas.length > 0);
    for (const row of combined.biodatas) {
      assert.equal(row.personalInfo.gender, 'female');
      assert.equal(row.personalInfo.state, 'Bihar');
      assert.equal(row.personalInfo.city, 'Patna');
      assert.equal(row.educationInfo.highestQualification, 'MBA');
    }

    // Scale check: 100 eligible profiles paginated with limit=12 -> totalPages = 9
    await Biodata.deleteMany({});
    const hundred = Array.from({ length: 100 }, (_, idx) =>
      makeProfile(owner._id, {
        personalInfo: { fullName: `Candidate ${idx + 1}`, dob: '1996-01-01', city: 'Patna', state: 'Bihar' },
      })
    );
    await Biodata.insertMany(hundred);
    const scaleRes = await fetch(`${baseUrl}/api/biodata/public?page=9&limit=12`).then((r) => r.json());
    assert.equal(scaleRes.pagination.total, 100);
    assert.equal(scaleRes.pagination.totalPages, 9);
    assert.equal(scaleRes.biodatas.length, 4);
    assert.equal(scaleRes.pagination.hasNextPage, false);
    assert.equal(scaleRes.pagination.hasPreviousPage, true);
  });

  it('validates complete LGD state/district dataset, optional caste, POST search & count accuracy', async () => {
    const jwt = require('jsonwebtoken');
    const indiaLocations = require('../src/services/indiaLocationService');
    const {
      validateStateDistrict,
      resolveLocationFromLegacyFields,
      getStates,
      getDistrictsByState,
    } = indiaLocations;

    // 1. LGD dataset integrity (28 States + 8 UTs = 36; 739 districts; zero orphan/duplicates)
    const allStates = getStates();
    assert.equal(allStates.length, 36);
    assert.equal(allStates.filter((s) => s.type === 'State').length, 28);
    assert.equal(allStates.filter((s) => s.type === 'UT').length, 8);

    const stateCodeSet = new Set(allStates.map((s) => s.code));
    assert.equal(stateCodeSet.size, 36);

    const biharDistricts = getDistrictsByState('10');
    assert.equal(biharDistricts.length, 38);
    for (const reqName of ['Rohtas', 'Patna', 'Bhojpur', 'Gaya', 'Buxar', 'Kaimur (Bhabua)', 'Aurangabad']) {
      assert.ok(
        biharDistricts.some((d) => d.name === reqName),
        `Expected Bihar district ${reqName}`
      );
    }

    const upDistricts = getDistrictsByState('9');
    assert.equal(upDistricts.length, 75);
    for (const reqName of ['Ballia', 'Varanasi', 'Gorakhpur', 'Ghazipur', 'Lucknow', 'Jaunpur']) {
      assert.ok(
        upDistricts.some((d) => d.name === reqName),
        `Expected UP district ${reqName}`
      );
    }

    // Location API endpoints
    const statesApi = await fetch(`${baseUrl}/api/biodata/locations/states`).then((r) => r.json());
    assert.equal(statesApi.states.length, 36);

    const biharApi = await fetch(`${baseUrl}/api/biodata/locations/districts/10`).then((r) => r.json());
    assert.equal(biharApi.state.name, 'Bihar');
    assert.equal(biharApi.districts.length, 38);

    const invalidStateRes = await fetch(`${baseUrl}/api/biodata/locations/districts/999`);
    assert.equal(invalidStateRes.status, 400);

    // Mismatched state/district check
    const rohtasDist = biharDistricts.find((d) => d.name === 'Rohtas');
    const balliaDist = upDistricts.find((d) => d.name === 'Ballia');
    assert.equal(validateStateDistrict('10', rohtasDist.code).valid, true);
    assert.equal(validateStateDistrict('9', rohtasDist.code).valid, false);
    assert.equal(validateStateDistrict('', rohtasDist.code).valid, false);

    // Legacy unambiguous city-only resolution
    const legacyResolved = resolveLocationFromLegacyFields({
      personalInfo: { city: 'Sasaram' },
    });
    assert.equal(legacyResolved.stateCode, '10');
    assert.equal(legacyResolved.districtCode, rohtasDist.code);
    assert.equal(legacyResolved.districtName, 'Rohtas');

    // 2. Authenticated POST /api/biodata with optional caste + location validation
    await Biodata.deleteMany({});
    const owner = await User.create({
      name: 'Location Test Owner',
      email: 'location-owner@example.com',
      password: 'Password123!',
    });
    const token = jwt.sign({ id: owner._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

    // Reject mismatched state + district on create
    const badCreate = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        personalInfo: { fullName: 'Invalid Loc', dob: '1997-01-01', gender: 'Female' },
        educationInfo: { highestQualification: 'B.Tech' },
        preferences: { contactName: 'Parent', contactPhone: '9876543210' },
        location: { stateCode: '9', districtCode: rohtasDist.code, city: 'Sasaram' },
      }),
    });
    assert.equal(badCreate.status, 400);

    // Allow omitted caste + valid Bihar -> Rohtas -> Sasaram
    const okCreate = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        personalInfo: { fullName: 'Ananya Verma', dob: '1998-05-10', gender: 'Female' },
        educationInfo: { highestQualification: 'MBA', occupation: 'Analyst' },
        preferences: { contactName: 'Father', contactPhone: '9876543210' },
        location: { stateCode: '10', districtCode: rohtasDist.code, city: 'Sasaram' },
        photoURL: 'https://res.cloudinary.com/demo/image/upload/v1/ananya.jpg',
        isPublic: true,
      }),
    });
    assert.equal(okCreate.status, 201);
    const createdDoc = await okCreate.json();
    assert.equal(createdDoc.location.stateName, 'Bihar');
    assert.equal(createdDoc.location.districtName, 'Rohtas');
    assert.equal(createdDoc.location.city, 'Sasaram');
    assert.equal(createdDoc.personalInfo.caste || '', '');

    // Seed additional profiles: Dehri-on-Sone (Rohtas, Groom, Rajput), Patna (Bride), Ballia UP (Groom)
    const patnaDist = biharDistricts.find((d) => d.name === 'Patna');
    await Biodata.insertMany([
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Vikash Singh',
          dob: '1995-03-14',
          gender: 'Male',
          city: 'Dehri-on-Sone',
          district: 'Rohtas',
          state: 'Bihar',
          caste: 'Rajput',
        },
        top: {
          location: {
            countryCode: 'IN',
            stateCode: '10',
            stateName: 'Bihar',
            districtCode: rohtasDist.code,
            districtName: 'Rohtas',
            city: 'Dehri-on-Sone',
          },
        },
      }),
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Sneha Gupta',
          dob: '1999-02-20',
          gender: 'Female',
          city: 'Patna',
          district: 'Patna',
          state: 'Bihar',
          caste: 'Gupta',
        },
        top: {
          location: {
            countryCode: 'IN',
            stateCode: '10',
            stateName: 'Bihar',
            districtCode: patnaDist.code,
            districtName: 'Patna',
            city: 'Patna',
          },
        },
      }),
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Manish Tiwari',
          dob: '1994-11-05',
          gender: 'Male',
          city: 'Ballia',
          district: 'Ballia',
          state: 'Uttar Pradesh',
          caste: 'Brahmin',
        },
        top: {
          location: {
            countryCode: 'IN',
            stateCode: '9',
            stateName: 'Uttar Pradesh',
            districtCode: balliaDist.code,
            districtName: 'Ballia',
            city: 'Ballia',
          },
        },
      }),
    ]);

    // 3. POST /api/biodata/public/search tests + count consistency
    const allSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: 1, limit: 12 }),
    }).then((r) => r.json());
    assert.equal(allSearch.totalEligiblePublic, 4);
    assert.equal(allSearch.pagination.total, 4);
    assert.equal(allSearch.biodatas.length, 4);

    // Bride only (must include undisclosed-community Ananya + Sneha)
    const brideSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lookingFor: 'Bride' }),
    }).then((r) => r.json());
    assert.equal(brideSearch.pagination.total, 2);
    assert.equal(brideSearch.totalEligiblePublic, 4);
    assert.ok(brideSearch.biodatas.every((b) => b.personalInfo.gender === 'female'));

    // Groom only
    const groomSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lookingFor: 'Groom' }),
    }).then((r) => r.json());
    assert.equal(groomSearch.pagination.total, 2);
    assert.ok(groomSearch.biodatas.every((b) => b.personalInfo.gender === 'male'));

    // Bihar -> Rohtas matches Sasaram + Dehri-on-Sone (2 profiles), NOT Patna
    const rohtasSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stateCode: '10', districtCode: rohtasDist.code }),
    }).then((r) => r.json());
    assert.equal(rohtasSearch.pagination.total, 2);
    const rohtasNames = rohtasSearch.biodatas.map((b) => b.personalInfo.fullName).sort();
    assert.deepEqual(rohtasNames, ['Ananya Verma', 'Vikash Singh']);

    // UP -> Ballia
    const balliaSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stateCode: '9', districtCode: balliaDist.code }),
    }).then((r) => r.json());
    assert.equal(balliaSearch.pagination.total, 1);
    assert.equal(balliaSearch.biodatas[0].personalInfo.fullName, 'Manish Tiwari');

    // Community filter
    const commSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ community: 'rajput' }),
    }).then((r) => r.json());
    assert.equal(commSearch.pagination.total, 1);
    assert.equal(commSearch.biodatas[0].personalInfo.fullName, 'Vikash Singh');

    // Mismatched state/district on search returns 400
    const badSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stateCode: '9', districtCode: rohtasDist.code }),
    });
    assert.equal(badSearch.status, 400);

    // State with 0 matching profiles (Goa '30') returns 0 cleanly
    const emptyState = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stateCode: '30' }),
    }).then((r) => r.json());
    assert.equal(emptyState.pagination.total, 0);
    assert.equal(emptyState.biodatas.length, 0);
  });

  it('supports global search on community/education/profession, strict AND combinations, and legacy city->state mappings', async () => {
    await Biodata.deleteMany({});
    const owner = await User.create({
      name: 'Search Regression Owner',
      email: 'search-owner@example.com',
      password: 'Password123!',
    });

    await Biodata.insertMany([
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Krishna Kumar Pandey',
          dob: '2000-06-13',
          gender: '',
          city: 'Ballia',
          district: '',
          state: '',
          caste: 'Bramhan',
        },
        educationInfo: { highestQualification: 'Bachelor of arts', occupation: 'Teacher' },
      }),
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Mina kumari',
          dob: '2004-01-07',
          gender: 'Female',
          city: 'sasaram',
          district: '',
          state: '',
          caste: 'shah',
        },
        educationInfo: { highestQualification: 'B.A Honuors(Geography)', occupation: 'Student' },
      }),
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Vina Vashudeva',
          dob: '2002-01-29',
          gender: 'Female',
          city: 'Hyderabaad',
          district: '',
          state: '',
          caste: 'Shah',
        },
        educationInfo: { highestQualification: 'MBA', occupation: 'Analyst' },
      }),
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Sunil Kumar',
          dob: '1999-07-14',
          gender: 'Male',
          city: 'Delhi',
          district: '',
          state: '',
          caste: 'Yadav',
        },
        educationInfo: { highestQualification: 'B.Tech (CS)', occupation: 'Developer' },
      }),
      makeProfile(owner._id, {
        personalInfo: {
          fullName: 'Geeta Kumari',
          dob: '2002-05-01',
          gender: 'Female',
          city: 'Sasaram',
          district: '',
          state: '',
          caste: 'Shah',
        },
        educationInfo: { highestQualification: 'B.A Honuors(Geography)', occupation: 'Teacher' },
      }),
    ]);

    // 1. Search "shah" matches publicly disclosed caste across Mina, Vina, Geeta (total 3)
    const shahSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ search: 'shah' }),
    }).then((r) => r.json());
    assert.equal(shahSearch.pagination.total, 3);

    // 2. Search never exposes private contact emails/phones
    const privateLeakSearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ search: 'private@example.com' }),
    }).then((r) => r.json());
    assert.equal(privateLeakSearch.pagination.total, 0);

    // 3. Missing gender appears in All Profiles (5 total), excluded from Bride (3) and Groom (1)
    const allRes = await fetch(`${baseUrl}/api/biodata/public`).then((r) => r.json());
    assert.equal(allRes.pagination.total, 5);
    const brideRes = await fetch(`${baseUrl}/api/biodata/public?lookingFor=Bride`).then((r) => r.json());
    assert.equal(brideRes.pagination.total, 3);
    const groomRes = await fetch(`${baseUrl}/api/biodata/public?lookingFor=Groom`).then((r) => r.json());
    assert.equal(groomRes.pagination.total, 1);

    // 4. Combined AND: Bride + Brahmin -> 0 (never falls back to all profiles!)
    const brideBrahmin = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lookingFor: 'Bride', community: 'Brahmin' }),
    }).then((r) => r.json());
    assert.equal(brideBrahmin.pagination.total, 0);
    assert.deepEqual(brideBrahmin.biodatas, []);

    // 5. Combined AND: Bride + Shah + Sasaram -> Mina & Geeta (2, excludes Vina in Hyderabaad)
    const brideShahSasaram = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lookingFor: 'Bride', community: 'Shah', search: 'Sasaram' }),
    }).then((r) => r.json());
    assert.equal(brideShahSasaram.pagination.total, 2);

    // 6. Legacy State resolution: Delhi ('7') -> Sunil Kumar; Telangana ('36') -> Vina Vashudeva
    const delhiRes = await fetch(`${baseUrl}/api/biodata/public?stateCode=7`).then((r) => r.json());
    assert.equal(delhiRes.pagination.total, 1);
    assert.equal(delhiRes.biodatas[0].personalInfo.fullName, 'Sunil Kumar');

    const tsRes = await fetch(`${baseUrl}/api/biodata/public?stateCode=36`).then((r) => r.json());
    assert.equal(tsRes.pagination.total, 1);
    assert.equal(tsRes.biodatas[0].personalInfo.fullName, 'Vina Vashudeva');

    // 7. Search "Teacher" matches Krishna & Geeta (occupation field)
    const teacherRes = await fetch(`${baseUrl}/api/biodata/public?search=Teacher`).then((r) => r.json());
    assert.equal(teacherRes.pagination.total, 2);

    // 8. Partial PATCH preserves existing personalInfo fields & persists optional schema fields
    const jwt = require('jsonwebtoken');
    const token = jwt.sign({ id: owner._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const krishna = await Biodata.findOne({ 'personalInfo.fullName': 'Krishna Kumar Pandey' });
    const patchRes = await fetch(`${baseUrl}/api/biodata/${krishna._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        personalInfo: { gender: 'Male', bloodGroup: 'O+', dietPreference: 'Vegetarian' },
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.personalInfo.fullName, 'Krishna Kumar Pandey');
    assert.equal(patched.personalInfo.city, 'Ballia');
    assert.equal(patched.personalInfo.caste, 'Brahmin');
    assert.equal(patched.personalInfo.gender, 'male');
    assert.equal(patched.personalInfo.bloodGroup, 'O+');
    assert.equal(patched.personalInfo.dietPreference, 'Vegetarian');

    // Groom now finds Krishna (2: Sunil + Krishna), Bride still 3 (no exact-match leak!)
    const groomAfterPatch = await fetch(`${baseUrl}/api/biodata/public?lookingFor=Groom`).then((r) => r.json());
    assert.equal(groomAfterPatch.pagination.total, 2);
    const brideAfterPatch = await fetch(`${baseUrl}/api/biodata/public?lookingFor=Bride`).then((r) => r.json());
    assert.equal(brideAfterPatch.pagination.total, 3);

    // Unrecognized gender filter returns 0 (never falls back to all profiles)
    const invalidGenderFilter = await fetch(`${baseUrl}/api/biodata/public?lookingFor=unknown`).then((r) => r.json());
    assert.equal(invalidGenderFilter.pagination.total, 0);
  });
});
