import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { startIsolatedTestDb } from './helpers/testDb.mjs';

const require = createRequire(import.meta.url);

let testDb = null;
let server = null;
let baseUrl = '';
let sinkFile = '';
let jwt = null;
let User = null;
let ContactEnquiry = null;
let TrustOtp = null;

function readSinkEmails() {
  if (!fs.existsSync(sinkFile)) return [];
  return fs
    .readFileSync(sinkFile, 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function extractOtp(email) {
  const lines = readSinkEmails();
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].to?.toLowerCase() === email.toLowerCase()) {
      const m = (lines[i].text || '').match(/(\d{6})/);
      if (m) return m[1];
    }
  }
  return null;
}

async function reqJson(urlPath, options = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('Contact & Support Complete Integration Suite (Isolated Local DB)', () => {
  let adminToken = '';
  let verifiedUser = null;
  let verifiedToken = '';
  let unverifiedUser = null;
  let unverifiedToken = '';

  before(async () => {
    process.env.JWT_SECRET = 'test-contact-jwt-secret-key-2026';
    process.env.ADMIN_NOTIFICATION_EMAIL = 'admin-qa@example.com';
    testDb = await startIsolatedTestDb('contact_support');
    sinkFile = testDb.sinkFile;
    jwt = require('jsonwebtoken');

    User = require('../src/models/User');
    ContactEnquiry = require('../src/models/ContactEnquiry');
    TrustOtp = require('../src/models/TrustOtp');

    const app = require('../src/app');
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    const adminUser = await User.create({
      name: 'QA Admin',
      email: 'admin-qa@example.com',
      password: 'Password@123',
      role: 'admin',
      emailVerified: true,
    });
    adminToken = jwt.sign({ id: adminUser._id, role: 'admin' }, process.env.JWT_SECRET);

    verifiedUser = await User.create({
      name: 'Priya Sharma',
      email: 'priya.verified@example.com',
      password: 'Password@123',
      role: 'user',
      emailVerified: true,
    });
    verifiedToken = jwt.sign({ id: verifiedUser._id, role: 'user' }, process.env.JWT_SECRET);

    unverifiedUser = await User.create({
      name: 'Rohan Verma',
      email: 'rohan.unverified@example.com',
      password: 'Password@123',
      role: 'user',
      emailVerified: false,
    });
    unverifiedToken = jwt.sign({ id: unverifiedUser._id, role: 'user' }, process.env.JWT_SECRET);
  });

  after(async () => {
    if (testDb) await testDb.stop(server);
  });

  it('rejects invalid email, short message (<10), and empty required fields', async () => {
    const r1 = await reqJson('/contact', {
      method: 'POST',
      body: JSON.stringify({ name: 'A', email: 'bad-email', topic: '', message: 'short' }),
    });
    assert.equal(r1.status, 400);

    const r2 = await reqJson('/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Test User',
        email: 'valid@example.com',
        topic: 'PDF Download',
        message: 'Too short',
      }),
    });
    assert.equal(r2.status, 400);
    assert.match(r2.data.message, /10 characters/i);
  });

  it('completes guest OTP flow in Hindi, stores in MongoDB, prevents duplicates, and emails admin + user', async () => {
    const email = 'guest.hindi@example.com';

    // Step 1: Request OTP
    const otpReq = await reqJson('/trust/code', {
      method: 'POST',
      body: JSON.stringify({ email, mode: 'contact' }),
    });
    assert.equal(otpReq.status, 200);
    assert.ok(otpReq.data.id);

    // Resend cooldown enforced
    const cooldownReq = await reqJson('/trust/code', {
      method: 'POST',
      body: JSON.stringify({ email, mode: 'contact' }),
    });
    assert.equal(cooldownReq.status, 429);

    const realCode = extractOtp(email);
    assert.match(realCode, /^\d{6}$/);

    // Wrong OTP rejected
    const badOtp = await reqJson('/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'सीता देवी',
        email,
        topic: 'PDF Download',
        preferredLanguage: 'Hindi',
        message: 'मेरा बायोडाटा PDF डाउनलोड नहीं हो रहा है, कृपया मदद करें।',
        verificationId: otpReq.data.id,
        code: realCode === '000000' ? '111111' : '000000',
      }),
    });
    assert.equal(badOtp.status, 400);

    // Correct OTP succeeds
    const okRes = await reqJson('/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'सीता देवी',
        email,
        topic: 'PDF Download',
        preferredLanguage: 'Hindi',
        message: 'मेरा बायोडाटा PDF डाउनलोड नहीं हो रहा है, कृपया मदद करें।',
        verificationId: otpReq.data.id,
        code: realCode,
        source: 'Contact Page',
      }),
    });
    assert.equal(okRes.status, 201);
    assert.equal(okRes.data.success, true);
    assert.match(okRes.data.referenceId, /^AG-[A-F0-9]{8}$/);

    // Saved properly in MongoDB
    const saved = await ContactEnquiry.findById(okRes.data.enquiryId);
    assert.equal(saved.topic, 'PDF Download');
    assert.equal(saved.preferredLanguage, 'Hindi');
    assert.equal(saved.source, 'Contact Page');
    assert.equal(saved.emailVerified, true);
    assert.equal(saved.referenceId, okRes.data.referenceId);

    // Single-use OTP cannot be reused
    const reuseRes = await reqJson('/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'सीता देवी',
        email,
        topic: 'PDF Download',
        preferredLanguage: 'Hindi',
        message: 'दोबारा यही कोड उपयोग करने की कोशिश कर रहे हैं।',
        verificationId: otpReq.data.id,
        code: realCode,
      }),
    });
    assert.equal(reuseRes.status, 400);

    // Verify admin notification & user confirmation emails dispatched to sink
    const mails = readSinkEmails();
    assert.ok(mails.some((m) => m.to === 'admin-qa@example.com' && m.subject.includes(okRes.data.referenceId)));
    assert.ok(mails.some((m) => m.to === email && m.subject.includes(okRes.data.referenceId)));
  });

  it('rejects expired OTP cleanly', async () => {
    const email = 'expired.guest@example.com';
    const otpReq = await reqJson('/trust/code', {
      method: 'POST',
      body: JSON.stringify({ email, mode: 'contact' }),
    });
    const code = extractOtp(email);
    await TrustOtp.updateOne({ _id: otpReq.data.id }, { $set: { expiresAt: new Date(Date.now() - 5000) } });

    const res = await reqJson('/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Expired Test',
        email,
        topic: 'Account & Login',
        preferredLanguage: 'English',
        message: 'Testing expired OTP handling properly.',
        verificationId: otpReq.data.id,
        code,
      }),
    });
    assert.equal(res.status, 400);
    assert.match(res.data.message, /expired/i);
  });

  it('allows server-verified logged-in user direct submission, enforces OTP if email changes or unverified', async () => {
    // 1. Verified user with matching account email => direct submission succeeds
    const directRes = await reqJson('/contact', {
      method: 'POST',
      headers: { Authorization: `Bearer ${verifiedToken}` },
      body: JSON.stringify({
        name: verifiedUser.name,
        email: verifiedUser.email,
        topic: 'Template Selection',
        preferredLanguage: 'Hinglish',
        message: 'Namaste, mujhe Madhubani template pasand aaya, ek question tha.',
      }),
    });
    assert.equal(directRes.status, 201);
    assert.match(directRes.data.referenceId, /^AG-[A-F0-9]{8}$/);

    // Duplicate rapid submission deduplicated safely
    const dupRes = await reqJson('/contact', {
      method: 'POST',
      headers: { Authorization: `Bearer ${verifiedToken}` },
      body: JSON.stringify({
        name: verifiedUser.name,
        email: verifiedUser.email,
        topic: 'Template Selection',
        preferredLanguage: 'Hinglish',
        message: 'Namaste, mujhe Madhubani template pasand aaya, ek question tha.',
      }),
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.data.duplicate, true);
    assert.equal(dupRes.data.referenceId, directRes.data.referenceId);

    // 2. Verified user changing email => OTP required (never trusts client flag)
    const changedEmailRes = await reqJson('/contact', {
      method: 'POST',
      headers: { Authorization: `Bearer ${verifiedToken}` },
      body: JSON.stringify({
        name: verifiedUser.name,
        email: 'different@example.com',
        emailVerified: true, // spoofed client flag must be ignored
        topic: 'Edit Biodata',
        message: 'Trying to submit using a different email address without OTP.',
      }),
    });
    assert.equal(changedEmailRes.status, 400);
    assert.match(changedEmailRes.data.message, /verification/i);

    // 3. Unverified logged-in user => OTP required
    const unverifiedRes = await reqJson('/contact', {
      method: 'POST',
      headers: { Authorization: `Bearer ${unverifiedToken}` },
      body: JSON.stringify({
        name: unverifiedUser.name,
        email: unverifiedUser.email,
        topic: 'Account & Login',
        message: 'Unverified account should still verify email via OTP.',
      }),
    });
    assert.equal(unverifiedRes.status, 400);
  });

  it('syncs Floating Help Widget (/trust/submit mode=help) with ContactEnquiry and Admin Messages', async () => {
    const email = 'widget.user@example.com';
    const otpReq = await reqJson('/trust/code', {
      method: 'POST',
      body: JSON.stringify({ email, mode: 'help' }),
    });
    const code = extractOtp(email);

    // Message shorter than 10 rejected consistently
    const shortRes = await reqJson('/trust/submit', {
      method: 'POST',
      body: JSON.stringify({
        id: otpReq.data.id,
        code,
        email,
        mode: 'help',
        topic: 'Privacy & Safety',
        language: 'English',
        message: 'Too short',
      }),
    });
    assert.equal(shortRes.status, 400);

    const helpRes = await reqJson('/trust/submit', {
      method: 'POST',
      body: JSON.stringify({
        id: otpReq.data.id,
        code,
        email,
        mode: 'help',
        topic: 'Privacy & Safety',
        language: 'English',
        message: 'How do I keep my family biodata completely private?',
      }),
    });
    assert.equal(helpRes.status, 201);
    assert.match(helpRes.data.referenceId, /^AG-[A-F0-9]{8}$/);

    // Admin Messages: filter by source=Floating Help Widget & search by referenceId
    const adminList = await reqJson(
      `/admin/enquiries?source=${encodeURIComponent('Floating Help Widget')}&search=${encodeURIComponent(helpRes.data.referenceId)}`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(adminList.status, 200);
    assert.equal(adminList.data.enquiries.length, 1);
    assert.equal(adminList.data.enquiries[0].source, 'Floating Help Widget');
    assert.equal(adminList.data.enquiries[0].topic, 'Privacy & Safety');
    assert.equal(adminList.data.enquiries[0].preferredLanguage, 'English');
    assert.equal(adminList.data.enquiries[0].emailVerified, true);

    // Mark as Read -> Replied -> Closed (Resolved)
    for (const nextStatus of ['Read', 'Replied', 'Closed']) {
      const stRes = await reqJson(`/admin/enquiries/${helpRes.data.id}/status`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: nextStatus }),
      });
      assert.equal(stRes.status, 200);
      assert.equal(stRes.data.enquiry.status, nextStatus);
    }
  });
});
