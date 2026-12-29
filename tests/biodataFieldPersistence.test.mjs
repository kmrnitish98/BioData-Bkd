import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createRequire } from 'node:module';
import { startIsolatedTestDb } from './helpers/testDb.mjs';

const require = createRequire(import.meta.url);

const buildFullSyntheticPayload = () => ({
  personalInfo: {
    fullName: "Aarav O'Brien शर्मा",
    dob: '2000-02-29',
    gender: 'male',
    height: '5\'10"',
    weight: '72 kg',
    bloodGroup: 'B+',
    maritalStatus: 'Never Married',
    city: 'Sasaram',
    district: 'Rohtas',
    state: 'Bihar',
    religion: 'Hindu',
    caste: 'Brahmin',
    gotra: 'Bharadwaj',
    zodiac: 'Pisces',
    complexion: 'Fair',
    motherTongue: 'Hindi',
    disability: 'None',
    profileCreatedBy: 'Parents',
    manglikStatus: 'No',
    dietPreference: 'Vegetarian',
    smoking: 'No',
    drinking: 'No',
    languagesKnown: ['Hindi', 'English', 'Bhojpuri'],
  },
  location: {
    countryCode: 'IN',
    stateCode: '10',
    stateName: 'Bihar',
    districtCode: '215',
    districtName: 'Rohtas',
    city: 'Sasaram',
  },
  educationInfo: {
    highestQualification: 'B.Tech',
    college: 'NIT Patna',
    passingYear: '2022',
    additionalQualification: 'AWS Certified',
    occupation: 'Software Engineer',
    occupationType: 'Private Sector',
    employmentType: 'Full-time',
    employer: 'Bharat Tech Solutions',
    workLocation: 'Bengaluru',
    annualIncome: '18 LPA',
    careerDescription: 'Senior backend engineer building distributed systems (भारत टेक).',
  },
  familyInfo: {
    fatherName: 'Rajesh Sharma',
    fatherOccupation: 'Government Teacher',
    motherName: 'Sunita Sharma',
    motherOccupation: 'Homemaker',
    nativePlace: 'Rohtas, Bihar',
    familyType: 'Joint',
    familyStatus: 'Middle Class',
    familyIncome: '12 LPA',
    siblings: [
      { name: 'Priya Sharma', role: 'Elder Sister', married: true },
      { name: 'Rohan Sharma', role: 'Younger Brother', married: false },
    ],
    brothersCount: 1,
    sistersCount: 1,
    marriedSiblings: 1,
    familyValues: ['Traditional', 'Moderate'],
    familyDescription: 'Respectful, well-educated joint family from Sasaram (रोहतास).',
  },
  preferences: {
    aboutMe: 'Simple, family-oriented professional who enjoys classical music.',
    partnerExpectations: 'Educated, understanding partner from a warm family.',
    preferredAgeMin: '23',
    preferredAgeMax: '27',
    preferredReligion: 'Hindu',
    preferredCaste: 'Brahmin',
    preferredLocation: 'Bihar / Bengaluru',
    preferredEducation: ['B.Tech', 'MBA', 'MCA'],
    preferredProfession: ['Software Engineer', 'Teacher'],
    preferredCity: ['Patna', 'Bengaluru', 'Delhi'],
    hobbies: ['Reading', 'Travel', 'Music'],
    contactName: 'Rajesh Sharma',
    contactPhone: '9876543210',
    contactEmail: 'rajesh.sharma.test@example.com',
  },
  photoURL: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
  photoPublicId: 'aguaa_test_photo_1',
  photos: [
    { url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg', publicId: 'aguaa_test_photo_1' },
    { url: 'https://res.cloudinary.com/demo/image/upload/sample2.jpg', publicId: 'aguaa_test_photo_2' },
  ],
  templateId: 'royal-gold',
  isPublic: true,
});

test('Biodata full 70-field persistence, partial PATCH, clearing, privacy & legacy compatibility', async () => {
  process.env.JWT_SECRET = 'test-secret-field-audit-only';
  const testDb = await startIsolatedTestDb('field_audit');
  const { mongoose } = testDb;
  const app = require('../src/app');
  const User = require('../src/models/User');
  const Biodata = require('../src/models/Biodata');
  const Community = require('../src/models/Community');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const owner = await User.create({
      name: 'Test Owner',
      email: 'owner.fieldaudit@example.com',
      password: 'Password123!',
    });
    const token = jwt.sign({ id: owner._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 1. Create full synthetic biodata (all 70 fields)
    const payload = buildFullSyntheticPayload();
    const createRes = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(payload),
    });
    assert.equal(createRes.status, 201, `Create failed: ${await createRes.clone().text()}`);
    const created = await createRes.json();
    assert.ok(created._id);

    // 2. Verify EVERY intended persisted field returned from owner GET /api/biodata/:id
    const ownerRes = await fetch(`${baseUrl}/api/biodata/${created._id}`, { headers: authHeaders });
    assert.equal(ownerRes.status, 200);
    const saved = await ownerRes.json();

    for (const [k, v] of Object.entries(payload.personalInfo)) {
      assert.deepEqual(saved.personalInfo[k], v, `personalInfo.${k} mismatch`);
    }
    for (const [k, v] of Object.entries(payload.educationInfo)) {
      assert.deepEqual(saved.educationInfo[k], v, `educationInfo.${k} mismatch`);
    }
    for (const [k, v] of Object.entries(payload.familyInfo)) {
      if (k === 'siblings') {
        assert.equal(saved.familyInfo.siblings.length, 2);
        assert.equal(saved.familyInfo.siblings[0].name, 'Priya Sharma');
        assert.equal(saved.familyInfo.siblings[0].married, true);
        assert.equal(saved.familyInfo.siblings[1].married, false);
      } else {
        assert.deepEqual(saved.familyInfo[k], v, `familyInfo.${k} mismatch`);
      }
    }
    for (const [k, v] of Object.entries(payload.preferences)) {
      assert.deepEqual(saved.preferences[k], v, `preferences.${k} mismatch`);
    }
    assert.equal(saved.location.stateCode, '10');
    assert.equal(saved.location.districtCode, '215');
    assert.equal(saved.location.city, 'Sasaram');
    assert.equal(saved.photoURL, payload.photoURL);
    assert.equal(saved.photoPublicId, payload.photoPublicId);
    assert.equal(saved.photos.length, 2);
    assert.equal(saved.templateId, 'royal-gold');
    assert.equal(saved.isPublic, true);

    // 3. Verify guest /preview strict allowlist privacy controls (and non-owner auth blocked from full GET)
    const otherUser = await User.create({
      name: 'Other User',
      email: 'other.fieldaudit@example.com',
      password: 'Password123!',
    });
    const otherToken = jwt.sign({ id: otherUser._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const otherGetFull = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.equal(otherGetFull.status, 403, 'Non-owner must be blocked from full biodata GET');

    const previewRes = await fetch(`${baseUrl}/api/biodata/${created._id}/preview`);
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.equal(preview.userId, undefined, 'userId must be excluded from preview');
    assert.equal(preview.photoPublicId, undefined, 'photoPublicId must be excluded from preview');
    assert.equal(preview.familyInfo, undefined, 'familyInfo must be excluded from preview');
    assert.equal(preview.personalInfo.dob, undefined, 'exact DOB must be excluded from preview');
    assert.ok(preview.personalInfo.age >= 18, 'derived integer age should be returned');
    assert.equal(preview.personalInfo.bloodGroup, undefined, 'bloodGroup excluded from preview');
    assert.equal(preview.personalInfo.disability, undefined, 'disability excluded from preview');
    assert.equal(preview.personalInfo.weight, undefined, 'weight excluded from preview');
    assert.equal(preview.personalInfo.smoking, undefined, 'smoking excluded from preview');
    assert.equal(preview.personalInfo.drinking, undefined, 'drinking excluded from preview');
    assert.equal(preview.educationInfo.annualIncome, undefined, 'personal income excluded from preview');
    assert.equal(preview.educationInfo.employer, undefined, 'employer excluded from preview');
    assert.equal(preview.educationInfo.workLocation, undefined, 'workLocation excluded from preview');
    assert.equal(preview.educationInfo.college, undefined, 'college excluded from preview');
    assert.equal(preview.preferences?.contactPhone, undefined, 'contactPhone must be excluded');
    assert.equal(preview.preferences?.contactEmail, undefined, 'contactEmail must be excluded');
    assert.equal(preview.preferences?.contactName, undefined, 'contactName must be excluded');
    assert.equal(preview.preferences?.partnerExpectations, undefined, 'partnerExpectations excluded from preview');
    assert.equal(preview.preferences?.preferredAgeMin, undefined, 'preferredAgeMin excluded from preview');
    assert.equal(preview.preferences?.preferredReligion, undefined, 'preferredReligion excluded from preview');
    assert.equal(preview.preferences?.preferredCaste, undefined, 'preferredCaste excluded from preview');
    assert.equal(preview.preferences?.preferredEducation, undefined, 'preferredEducation excluded from preview');
    assert.equal(preview.photos?.[0]?.publicId, undefined, 'photo publicId excluded from preview');

    // 4. Verify Explore public search & strict allowlist
    const exploreRes = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lookingFor: 'Groom',
        stateCode: '10',
        districtCode: '215',
        community: 'Brahmin',
        search: 'Private Sector',
      }),
    });
    assert.equal(exploreRes.status, 200);
    const exploreData = await exploreRes.json();
    assert.equal(exploreData.biodatas.length, 1);
    const pub = exploreData.biodatas[0];
    assert.equal(pub.familyInfo, undefined);
    assert.equal(pub.preferences, undefined);
    assert.equal(pub.personalInfo.dob, undefined);
    assert.equal(pub.educationInfo.annualIncome, undefined, 'personal income must be excluded from Explore');
    assert.equal(pub.personalInfo.city, 'Sasaram');
    assert.equal(pub.personalInfo.district, 'Rohtas');
    assert.equal(pub.personalInfo.state, 'Bihar');

    // 5. Partial PATCH preserves sibling fields across every subdocument
    const patch1 = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ personalInfo: { bloodGroup: 'O+' } }),
    });
    assert.equal(patch1.status, 200);
    const p1 = await patch1.json();
    assert.equal(p1.personalInfo.bloodGroup, 'O+');
    assert.equal(p1.personalInfo.manglikStatus, 'No');
    assert.equal(p1.personalInfo.fullName, "Aarav O'Brien शर्मा");
    assert.equal(p1.personalInfo.city, 'Sasaram');
    assert.equal(p1.educationInfo.workLocation, 'Bengaluru');

    // 6. Explicit clearing of city, district, state, caste, counts=0, siblings=[]
    const patchClear = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({
        personalInfo: { city: '', caste: '' },
        location: { stateCode: '', stateName: '', districtCode: '', districtName: '', city: '' },
        familyInfo: { brothersCount: 0, sistersCount: 0, marriedSiblings: 0, siblings: [] },
      }),
    });
    assert.equal(patchClear.status, 200);
    const cleared = await patchClear.json();
    assert.equal(cleared.personalInfo.city, '');
    assert.equal(cleared.personalInfo.state, '');
    assert.equal(cleared.personalInfo.district, '');
    assert.equal(cleared.personalInfo.caste, '');
    assert.equal(cleared.location.stateCode, '');
    assert.equal(cleared.location.districtCode, '');
    assert.equal(cleared.location.city, '');
    assert.equal(cleared.familyInfo.brothersCount, 0);
    assert.equal(cleared.familyInfo.siblings.length, 0);

    // 7. Invalid updates rejected
    const badGender = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ personalInfo: { gender: 'unknown' } }),
    });
    assert.equal(badGender.status, 400);

    const badDob = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ personalInfo: { dob: '2018-01-01' } }),
    });
    assert.equal(badDob.status, 400);

    const badPhone = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ preferences: { contactPhone: '12' } }),
    });
    assert.equal(badPhone.status, 400);

    // 8. Privacy toggle hides profile from Explore and preview
    const hideRes = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ isPublic: false }),
    });
    assert.equal(hideRes.status, 200);
    const hiddenPreview = await fetch(`${baseUrl}/api/biodata/${created._id}/preview`);
    assert.equal(hiddenPreview.status, 403);

    // 9. Legacy document missing gender/location/new fields reads safely
    const legacy = await Biodata.collection.insertOne({
      userId: owner._id,
      isPublic: true,
      photoURL: 'https://res.cloudinary.com/demo/image/upload/legacy.jpg',
      personalInfo: { fullName: 'Legacy User', dob: '1995-05-10', city: 'Patna' },
      educationInfo: { highestQualification: 'BA' },
      preferences: { contactName: 'Parent', contactPhone: '9876543211' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const legacyRes = await fetch(`${baseUrl}/api/biodata/${legacy.insertedId}`, { headers: authHeaders });
    assert.equal(legacyRes.status, 200);
    const legacyDoc = await legacyRes.json();
    assert.equal(legacyDoc.personalInfo.fullName, 'Legacy User');

    const meRes = await fetch(`${baseUrl}/api/biodata/user/me`, { headers: authHeaders });
    assert.equal(meRes.status, 200);
    const myDocs = await meRes.json();
    const meLegacy = myDocs.find((d) => String(d._id) === String(legacy.insertedId));
    assert.equal(meLegacy.exploreStatus.missingGender, true);

    await Community.deleteMany({});
  } finally {
    await testDb.stop(server);
  }
});
