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
let Community = null;
let jwt = null;

describe('Dynamic Community Management, Privacy, Normalization & Explore Fetching (Isolated DB)', () => {
  before(async () => {
    process.env.JWT_SECRET = 'test_jwt_secret_community_isolated_987654321';
    testDb = await startIsolatedTestDb('community');

    const app = require('../src/app');
    jwt = require('jsonwebtoken');
    User = require('../src/models/User');
    Biodata = require('../src/models/Biodata');
    Community = require('../src/models/Community');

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

  it('handles safe Explore defaults, normalization, duplicate prevention, private/public lifecycle & admin governance', async () => {
    const {
      normalizeCommunityName,
      validateCommunityName,
      findOrCreateCommunity,
      resetCommunitySeedCache,
    } = require('../src/services/communityService');
    resetCommunitySeedCache();

    // 1. Default sentinel queries on empty DB succeed cleanly with 0 results (never throw 500)
    const emptySearch = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lookingFor: 'All Profiles',
        community: 'All Communities',
        state: 'All States',
        city: 'All Districts',
        minAge: '',
        maxAge: null,
        search: '   ',
      }),
    });
    assert.equal(emptySearch.status, 200);
    const emptyJson = await emptySearch.json();
    assert.equal(emptyJson.pagination.total, 0);
    assert.deepEqual(emptyJson.biodatas, []);

    // 2. Unicode normalization & validation rejections
    assert.equal(normalizeCommunityName('  Yadav   Samaj  ').normalized, 'yadav samaj');
    assert.equal(normalizeCommunityName('YADAV').normalized, 'yadav');
    for (const badVal of [
      '',
      '   ',
      'Other',
      'अन्य',
      'OBC',
      'General',
      '123456',
      'https://spam.example.com',
      'test@example.com',
      '9876543210',
      '<script>alert(1)</script>',
      'Aaaaaa',
    ]) {
      assert.equal(validateCommunityName(badVal).valid, false, `Should reject "${badVal}"`);
    }
    assert.equal(validateCommunityName('कुशवाहा').valid, true);
    assert.equal(validateCommunityName('Bhadouriya').valid, true);

    // 3. Seed users (regular + admin)
    const [member, admin] = await User.create([
      { name: 'Member User', email: 'member@example.com', password: 'Password123!', role: 'user' },
      { name: 'Admin User', email: 'admin@example.com', password: 'Password123!', role: 'admin' },
    ]);
    const memberToken = jwt.sign({ id: member._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const adminToken = jwt.sign({ id: admin._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

    // Non-admin blocked from admin community API
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/communities`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(unauthAdmin.status, 403);

    // 4. Reject invalid community on biodata POST (400)
    const invalidBiodataRes = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({
        personalInfo: { fullName: 'Test Candidate', dob: '1997-01-10', city: 'Patna', caste: 'Other' },
        educationInfo: { highestQualification: 'B.Tech' },
        preferences: { contactName: 'Parent', contactPhone: '9876543210' },
      }),
    });
    assert.equal(invalidBiodataRes.status, 400);

    // 5. Private biodata with custom community MUST NOT expose custom community in public directory
    const privateCreate = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({
        personalInfo: {
          fullName: 'Ragini Kumari',
          dob: '1998-06-15',
          gender: 'Female',
          city: 'Sasaram',
          district: 'Rohtas',
          state: 'Bihar',
          caste: 'SecretCustomCaste',
        },
        educationInfo: { highestQualification: 'MBA', occupation: 'Analyst' },
        preferences: { contactName: 'Father Private', contactPhone: '9876543210', contactEmail: 'priv@example.com' },
        photoURL: 'https://res.cloudinary.com/demo/image/upload/v1/ragini.jpg',
        isPublic: false,
      }),
    });
    assert.equal(privateCreate.status, 201);
    const createdPrivate = await privateCreate.json();

    let publicDir = await fetch(`${baseUrl}/api/communities`).then((r) => r.json());
    assert.equal(
      publicDir.communities.some((c) => c.normalizedName === 'secretcustomcaste'),
      false,
      'Private biodata custom community must not appear in public directory'
    );

    // 6. Publish the private biodata -> auto-registers custom community & exposes it in Explore + directory
    const publishRes = await fetch(`${baseUrl}/api/biodata/${createdPrivate._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ isPublic: true }),
    });
    assert.equal(publishRes.status, 200);

    publicDir = await fetch(`${baseUrl}/api/communities`).then((r) => r.json());
    assert.ok(
      publicDir.communities.some((c) => c.normalizedName === 'secretcustomcaste'),
      'Published biodata custom community appears dynamically in /api/communities'
    );

    // Explore search for newly published custom community finds Ragini & omits private fields
    const exploreNewComm = await fetch(`${baseUrl}/api/biodata/public/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ community: 'SecretCustomCaste' }),
    }).then((r) => r.json());
    assert.equal(exploreNewComm.pagination.total, 1);
    assert.equal(exploreNewComm.biodatas[0].personalInfo.fullName, 'Ragini Kumari');
    assert.equal(exploreNewComm.biodatas[0].preferences, undefined);

    // 7. Custom Hindi community & simultaneous submissions prevent duplicate DB records
    const [r1, r2] = await Promise.all([
      findOrCreateCommunity('  सूर्यवंशी  ', { source: 'user_submitted', isPublic: true }),
      findOrCreateCommunity('सूर्यवंशी', { source: 'user_submitted', isPublic: true }),
    ]);
    assert.equal(String(r1.community._id), String(r2.community._id));
    const hindiCount = await Community.countDocuments({ normalizedName: 'सूर्यवंशी' });
    assert.equal(hindiCount, 1);

    // Uppercase/lowercase variants resolve to existing community cleanly
    const y1 = await findOrCreateCommunity('YADAV', { source: 'user_submitted', isPublic: true });
    const y2 = await findOrCreateCommunity('  yadav ', { source: 'user_submitted', isPublic: true });
    assert.equal(y1.canonicalName, 'Yadav');
    assert.equal(y2.canonicalName, 'Yadav');
    assert.equal(await Community.countDocuments({ normalizedName: 'yadav' }), 1);

    // 8. Legacy eligible public biodata inserted directly (missing optional preferences/location/gender)
    await Biodata.collection.insertOne({
      userId: member._id,
      shortId: `leg${crypto.randomBytes(3).toString('hex')}`,
      isPublic: true,
      photoURL: 'https://res.cloudinary.com/demo/image/upload/v1/legacy.jpg',
      personalInfo: { fullName: 'Legacy User', age: 29, city: 'Patna', caste: 'LegacyKalwar' },
      educationInfo: { highestQualification: 'Graduate' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const afterLegacyDir = await fetch(`${baseUrl}/api/communities`).then((r) => r.json());
    assert.ok(afterLegacyDir.communities.some((c) => c.normalizedName === 'legacykalwar'));

    // 9. Suspicious community stays pending until admin approves
    const susp = await findOrCreateCommunity('Test whatsapp group', {
      source: 'user_submitted',
      isPublic: true,
    });
    assert.equal(susp.community.status, 'pending');
    const dirWithPending = await fetch(`${baseUrl}/api/communities`).then((r) => r.json());
    assert.equal(
      dirWithPending.communities.some((c) => c.normalizedName === 'test whatsapp group'),
      false
    );

    // 10. Admin lists, disables (preserving biodata), does NOT auto-reactivate on user submit, edits & merges
    const adminList = await fetch(`${baseUrl}/api/admin/communities?search=SecretCustomCaste`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    assert.equal(adminList.communities.length, 1);
    const targetComm = adminList.communities[0];
    assert.equal(targetComm.publicProfileCount, 1);

    // Disable community
    const disableRes = await fetch(`${baseUrl}/api/admin/communities/${targetComm._id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'disabled' }),
    });
    assert.equal(disableRes.status, 200);

    // Biodata still exists untouched!
    const stillExists = await Biodata.findById(createdPrivate._id).lean();
    assert.ok(stillExists);

    // Resubmitting the disabled community NEVER auto-reactivates it
    const resubmit = await findOrCreateCommunity('secretcustomcaste', {
      source: 'user_submitted',
      isPublic: true,
    });
    assert.equal(resubmit.disabled, true);
    assert.equal(resubmit.community.status, 'disabled');

    // Public directory excludes disabled community
    const dirDisabled = await fetch(`${baseUrl}/api/communities`).then((r) => r.json());
    assert.equal(
      dirDisabled.communities.some((c) => c.normalizedName === 'secretcustomcaste'),
      false
    );

    // Reactivate community cleanly
    await fetch(`${baseUrl}/api/admin/communities/${targetComm._id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'active' }),
    });

    // Admin approve pending
    await fetch(`${baseUrl}/api/admin/communities/${susp.community._id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'active' }),
    });

    // Admin merge confirmed duplicate into target without touching biodatas
    const dup = await findOrCreateCommunity('CustomAliasDup', {
      source: 'user_submitted',
      isPublic: true,
    });
    const mergeRes = await fetch(`${baseUrl}/api/admin/communities/${dup.community._id}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ targetId: targetComm._id }),
    });
    assert.equal(mergeRes.status, 200);
    const mergedJson = await mergeRes.json();
    assert.ok(mergedJson.target.aliases.includes('customaliasdup'));
  });
});
