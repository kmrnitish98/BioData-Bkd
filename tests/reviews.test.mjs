import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT_DB = 27023;
const MONGO_URI = `mongodb://127.0.0.1:${TEST_PORT_DB}/aguaa_reviews_unit_test`;

let mongodProc = null;
let server = null;
let baseUrl = '';
let dbDir = '';
let sinkFile = '';
let mongoose = null;

function extractOtp(email) {
  const lines = fs
    .readFileSync(sinkFile, 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].to?.toLowerCase() === email.toLowerCase()) {
      const m = (lines[i].text || '').match(/(\d{6})/);
      if (m) return m[1];
    }
  }
  return null;
}

describe('Complete Review Moderation, Privacy & Retirement Suite (Isolated Local DB)', () => {
  before(async () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'aguaa-rev-test-'));
    dbDir = path.join(tmpBase, 'db');
    sinkFile = path.join(tmpBase, 'email-sink.jsonl');
    fs.mkdirSync(dbDir, { recursive: true });
    fs.writeFileSync(sinkFile, '');

    process.env.NODE_ENV = 'development';
    process.env.MONGO_URI = MONGO_URI;
    process.env.JWT_SECRET = 'aguaa_review_test_secret_12345';
    process.env.EMAIL_TEST_SINK_FILE = sinkFile;

    mongodProc = spawn(
      MONGOD_PATH,
      ['--dbpath', dbDir, '--port', String(TEST_PORT_DB), '--bind_ip', '127.0.0.1', '--wiredTigerCacheSizeGB', '0.25', '--quiet'],
      { stdio: 'ignore' }
    );
    await new Promise((r) => setTimeout(r, 2200));

    mongoose = require('mongoose');
    const connectDB = require('../src/config/db');
    await connectDB();
    await mongoose.connection.dropDatabase();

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
    if (server) await new Promise((r) => server.close(r));
    if (mongoose) await mongoose.disconnect();
    if (mongodProc?.pid) {
      spawn('taskkill', ['/pid', String(mongodProc.pid), '/f', '/t'], { stdio: 'ignore' });
    }
    if (dbDir) {
      setTimeout(() => {
        try { fs.rmSync(path.dirname(dbDir), { recursive: true, force: true }); } catch { /* ignore */ }
      }, 600);
    }
  });

  it('covers OTP verification, expired/invalid OTP, pending default, admin auth, moderation lifecycle, sample retirement, and 15-cap priority', async () => {
    const User = require('../src/models/User');
    const Review = require('../src/models/Review');
    const TrustOtp = require('../src/models/TrustOtp');

    const regularUser = await User.create({
      name: 'Normal User',
      mobile: '9876501111',
      email: 'normal.rev@example.com',
      password: 'Password123!',
      role: 'user',
      isVerified: true,
    });
    const adminUser = await User.create({
      name: 'Review Moderator',
      mobile: '9876502222',
      email: 'admin.rev@example.com',
      password: 'Password123!',
      role: 'admin',
      isVerified: true,
    });

    const loginNormal = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: regularUser.email, password: 'Password123!' }),
    });
    const normalCookie = (loginNormal.headers.get('set-cookie') || '').split(';')[0];

    const loginAdmin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminUser.email, password: 'Password123!' }),
    });
    const adminCookie = (loginAdmin.headers.get('set-cookie') || '').split(';')[0];

    // 16. Non-admin & unauthenticated admin endpoints denied
    assert.equal((await fetch(`${baseUrl}/api/admin/reviews`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/reviews`, { headers: { Cookie: normalCookie } })).status,
      403
    );

    // 0 approved initially
    const initPub = await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json());
    assert.equal(initPub.reviews.length, 0);
    assert.equal(initPub.samplesRetired, false);

    // 1. Review OTP generation
    const otpReq = await fetch(`${baseUrl}/api/trust/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'family1@example.com', mode: 'review' }),
    });
    assert.equal(otpReq.status, 200);
    const { id: otpId } = await otpReq.json();
    const realOtp = extractOtp('family1@example.com');
    assert.match(realOtp, /^\d{6}$/);

    // 2. Invalid OTP rejection
    const badOtpSubmit = await fetch(`${baseUrl}/api/trust/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: otpId,
        code: '000000',
        mode: 'review',
        email: 'family1@example.com',
        displayName: 'Kavita Verma',
        message: 'Very helpful Hindi biodata maker.',
        consent: true,
      }),
    });
    assert.equal(badOtpSubmit.status, 400);

    // 3. Expired OTP rejection
    const expiredOtpDoc = await TrustOtp.create({
      email: 'expired@example.com',
      mode: 'review',
      codeHash: 'deadbeef'.repeat(8),
      expiresAt: new Date(Date.now() - 60_000),
      lastSentAt: new Date(),
    });
    const expSubmit = await fetch(`${baseUrl}/api/trust/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: String(expiredOtpDoc._id),
        code: '123456',
        mode: 'review',
        email: 'expired@example.com',
        displayName: 'Old User',
        message: 'Testing expired OTP behavior cleanly.',
        consent: true,
      }),
    });
    assert.equal(expSubmit.status, 400);

    // 4-5. Successful OTP verification & pending DB persistence (client spoof ignored)
    const okSubmit = await fetch(`${baseUrl}/api/trust/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: otpId,
        code: realOtp,
        mode: 'review',
        email: 'family1@example.com',
        displayName: 'Kavita Verma',
        message: 'Very helpful Hindi biodata maker.',
        consent: true,
        rating: 5,
        status: 'approved', // must be ignored
      }),
    });
    assert.equal(okSubmit.status, 201);
    const createdBody = await okSubmit.json();
    assert.equal(createdBody.status, 'pending');

    // OTP single-use enforcement
    const reuseSubmit = await fetch(`${baseUrl}/api/trust/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: otpId,
        code: realOtp,
        mode: 'review',
        email: 'family1@example.com',
        displayName: 'Kavita Verma',
        message: 'Second submit attempt.',
        consent: true,
      }),
    });
    assert.equal(reuseSubmit.status, 400);

    // 6-7. Pending review visible in admin (with email) and hidden from public
    const adminList1 = await fetch(`${baseUrl}/api/admin/reviews?status=pending`, {
      headers: { Cookie: adminCookie },
    }).then((r) => r.json());
    assert.equal(adminList1.reviews.length, 1);
    assert.equal(adminList1.reviews[0].email, 'family1@example.com');
    assert.equal(adminList1.stats.pending, 1);

    const pubStillEmpty = await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json());
    assert.equal(pubStillEmpty.reviews.length, 0);

    // 8-9. Approve -> visible on public, private email excluded
    const approveRes = await fetch(`${baseUrl}/api/admin/reviews/${createdBody.id}/approve`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });
    assert.equal(approveRes.status, 200);

    const pubOne = await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json());
    assert.equal(pubOne.reviews.length, 1);
    assert.equal(pubOne.reviews[0].displayName, 'Kavita Verma');
    assert.equal(pubOne.reviews[0].rating, 5);
    assert.equal(pubOne.reviews[0].email, undefined);
    assert.equal(pubOne.samplesRetired, false);

    // 10. Reject & Restore
    const rejectRes = await fetch(`${baseUrl}/api/admin/reviews/${createdBody.id}/reject`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ reason: 'Moderation note internal' }),
    });
    assert.equal(rejectRes.status, 200);
    assert.equal((await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json())).reviews.length, 0);

    const restoreRes = await fetch(`${baseUrl}/api/admin/reviews/${createdBody.id}/restore`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });
    assert.equal(restoreRes.status, 200);
    await fetch(`${baseUrl}/api/admin/reviews/${createdBody.id}/approve`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });

    // 11. Hide & restore visibility
    await fetch(`${baseUrl}/api/admin/reviews/${createdBody.id}/visibility`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });
    assert.equal((await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json())).reviews.length, 0);
    await fetch(`${baseUrl}/api/admin/reviews/${createdBody.id}/visibility`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });
    assert.equal((await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json())).reviews.length, 1);

    // 14. Duplicate prevention (direct service check)
    const { createVerifiedPendingReview } = require('../src/services/reviewService');
    const dupCheck = await createVerifiedPendingReview({
      displayName: 'Kavita Verma',
      email: 'family1@example.com',
      message: 'Very helpful Hindi biodata maker.',
    });
    assert.equal(dupCheck.duplicate, true);

    // 17. Legacy review compatibility + unverified review never auto-approved
    await Review.create({
      displayName: 'Legacy User',
      email: 'legacy@example.com',
      message: 'Legacy schema review with consent field only.',
      consent: true,
      emailVerified: true,
      status: 'approved',
      approvedAt: new Date(Date.now() - 5000),
    });
    await Review.create({
      displayName: 'Unverified Legacy',
      email: 'unverified@example.com',
      message: 'Should never appear publicly.',
      consent: true,
      emailVerified: false,
      status: 'approved',
    });

    const pubTwo = await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json());
    assert.equal(pubTwo.reviews.length, 2);
    assert.equal(pubTwo.samplesRetired, false);

    // Permanent sample retirement upon reaching 3 approved reviews & staying retired even if deleted below 3
    const rev3 = await Review.create({
      displayName: 'Third Reviewer',
      email: 'third@example.com',
      message: 'Third approved review retires sample cards permanently.',
      consent: true,
      emailVerified: true,
      status: 'approved',
      approvedAt: new Date(),
    });
    const pubThree = await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json());
    assert.equal(pubThree.reviews.length, 3);
    assert.equal(pubThree.samplesRetired, true);

    // 13. Delete 3rd review -> drops to 2 approved, YET samplesRetired stays permanently true!
    const delRes = await fetch(`${baseUrl}/api/admin/reviews/${rev3._id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delRes.status, 200);
    const afterDelPub = await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json());
    assert.equal(afterDelPub.reviews.length, 2);
    assert.equal(afterDelPub.samplesRetired, true);

    // 12 & Max 15 cap + Featured priority across 20 approved reviews
    const bulk = [];
    for (let i = 1; i <= 18; i += 1) {
      bulk.push({
        displayName: `Family ${i}`,
        email: `fam${i}@example.com`,
        message: `Genuine review number ${i} from our family.`,
        consent: true,
        publicationConsent: true,
        emailVerified: true,
        status: 'approved',
        approvedAt: new Date(Date.now() - (25 - i) * 1000),
        rating: i % 2 === 0 ? 4 : null, // keep genuine unrated rows unrated
      });
    }
    const insertedBulk = await Review.insertMany(bulk);
    // Feature oldest one (#0 -> Family 1) and confirm it jumps to index 0!
    await fetch(`${baseUrl}/api/admin/reviews/${insertedBulk[0]._id}/feature`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });

    const cappedPub = await fetch(`${baseUrl}/api/trust/reviews`).then((r) => r.json());
    assert.equal(cappedPub.reviews.length, 15);
    assert.equal(cappedPub.reviews[0].displayName, 'Family 1');
    assert.equal(cappedPub.reviews[0].isFeatured, true);
    assert.equal(cappedPub.reviews[0].rating, null); // no fake default rating
  });
});
