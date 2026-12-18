import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT_DB = 27020;
const MONGO_URI = `mongodb://127.0.0.1:${TEST_PORT_DB}/aguaa_backend_unit_test`;

let mongodProc = null;
let server = null;
let baseUrl = '';
let dbDir = '';
let sinkFile = '';
let mongoose = null;

function extractOtp(email) {
  const lines = fs.readFileSync(sinkFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].to?.toLowerCase() === email.toLowerCase()) {
      const m = (lines[i].text || '').match(/(\d{6})/);
      if (m) return m[1];
    }
  }
  return null;
}

describe('AGUAA Backend API Integration Suite (Isolated Local DB)', () => {
  before(async () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'aguaa-be-test-'));
    dbDir = path.join(tmpBase, 'db');
    sinkFile = path.join(tmpBase, 'email-sink.jsonl');
    fs.mkdirSync(dbDir, { recursive: true });
    fs.writeFileSync(sinkFile, '');

    process.env.NODE_ENV = 'development';
    process.env.MONGO_URI = MONGO_URI;
    process.env.JWT_SECRET = 'aguaa_backend_test_secret_12345';
    process.env.EMAIL_TEST_SINK_FILE = sinkFile;

    mongodProc = spawn(MONGOD_PATH, ['--dbpath', dbDir, '--port', String(TEST_PORT_DB), '--bind_ip', '127.0.0.1', '--quiet'], {
      stdio: 'ignore',
    });
    await new Promise((r) => setTimeout(r, 1800));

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
      setTimeout(() => fs.rmSync(path.dirname(dbDir), { recursive: true, force: true }), 500);
    }
  });

  it('health check returns ok', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'ok');
  });

  it('enforces auth, private-by-default biodata CRUD, validation, and 403 ownership privacy', async () => {
    // Signup User A
    const signupA = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Owner A',
        mobile: '9876501010',
        email: 'owner.a@example.com',
        password: 'Password123!',
      }),
    });
    assert.equal(signupA.status, 201);
    const cookieA = (signupA.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookieA.includes('token='));

    // Reject underage DOB (< 18)
    const underageRes = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        personalInfo: { fullName: 'Minor User', dob: '2016-01-01', caste: 'Sharma' },
        educationInfo: { highestQualification: 'School' },
        preferences: { contactName: 'Parent', contactPhone: '9876501010' },
      }),
    });
    assert.equal(underageRes.status, 400);

    // Reject invalid mobile
    const badPhoneRes = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        personalInfo: { fullName: 'Adult User', dob: '1997-01-01', caste: 'Sharma' },
        educationInfo: { highestQualification: 'B.Tech' },
        preferences: { contactName: 'Parent', contactPhone: '1234' },
      }),
    });
    assert.equal(badPhoneRes.status, 400);

    // Create valid biodata — remains private by default
    const createRes = await fetch(`${baseUrl}/api/biodata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        personalInfo: { fullName: 'Anil Kumar Verma', dob: '1997-02-14', caste: 'Kayastha', city: 'Patna' },
        educationInfo: { highestQualification: 'B.Tech', occupation: 'Engineer' },
        familyInfo: { fatherName: 'Rajesh Verma', nativePlace: 'Patna' },
        preferences: { aboutMe: 'Grounded and family-oriented.', contactName: 'Rajesh Verma', contactPhone: '9876501010' },
        templateId: 'royal-gold',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.isPublic, false);
    assert.equal(created.templateId, 'royal-gold');

    // Signup User B and verify private read/preview/patch blocked (403)
    const signupB = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Viewer B',
        mobile: '9876502020',
        email: 'viewer.b@example.com',
        password: 'Password123!',
      }),
    });
    const cookieB = (signupB.headers.get('set-cookie') || '').split(';')[0];

    const readPriv = await fetch(`${baseUrl}/api/biodata/${created._id}`, { headers: { Cookie: cookieB } });
    assert.equal(readPriv.status, 403);
    const patchPriv = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieB },
      body: JSON.stringify({ isPublic: true }),
    });
    assert.equal(patchPriv.status, 403);

    // Owner publishes -> /public strips familyInfo & contact details
    const pubPatch = await fetch(`${baseUrl}/api/biodata/${created._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ isPublic: true }),
    });
    assert.equal(pubPatch.status, 200);

    const pubList = await fetch(`${baseUrl}/api/biodata/public`).then((r) => r.json());
    const found = pubList.biodatas.find((b) => b._id === created._id);
    assert.ok(found);
    assert.equal(found.familyInfo, undefined);
    assert.equal(found.preferences?.contactPhone, undefined);
  });

  it('enforces one-time OTP verification for contact and review moderation', async () => {
    // Contact requires valid OTP
    const noOtp = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Suman',
        email: 'suman@example.com',
        subject: 'Technical Support',
        message: 'Testing contact verification requirement cleanly.',
      }),
    });
    assert.equal(noOtp.status, 400);

    const codeRes = await fetch(`${baseUrl}/api/trust/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'suman@example.com', mode: 'contact' }),
    });
    assert.equal(codeRes.status, 200);
    const { id } = await codeRes.json();
    const otp = extractOtp('suman@example.com');
    assert.match(otp, /^\d{6}$/);

    // Resend immediately hits 429 cooldown
    const cooldownRes = await fetch(`${baseUrl}/api/trust/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'suman@example.com', mode: 'contact' }),
    });
    assert.equal(cooldownRes.status, 429);

    const okContact = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Suman',
        email: 'suman@example.com',
        subject: 'Technical Support',
        message: 'Testing contact verification requirement cleanly.',
        verificationId: id,
        code: otp,
      }),
    });
    assert.equal(okContact.status, 201);

    // Reusing same OTP fails
    const reuseRes = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Suman',
        email: 'suman@example.com',
        subject: 'Technical Support',
        message: 'Second attempt with same OTP.',
        verificationId: id,
        code: otp,
      }),
    });
    assert.equal(reuseRes.status, 400);
  });

  it('enforces blog publication, admin authorization, XSS sanitization, scheduling, slug redirect & categories', async () => {
    const User = require('../src/models/User');
    const Blog = require('../src/models/Blog');
    const { seedStarterBlogs } = require('../src/seeds/starterBlogs');

    // Seed 9 starter articles cleanly in test DB
    await seedStarterBlogs(Blog, { defaultStatus: 'published' });

    // Create normal user + admin user in isolated DB
    await User.create({
      name: 'Blog Reader',
      mobile: '9876543001',
      email: 'reader@example.com',
      password: 'Password123!',
      isVerified: true,
    });
    await User.create({
      name: 'Blog Admin',
      mobile: '9876543002',
      email: 'blogadmin@example.com',
      password: 'Password123!',
      role: 'admin',
      isVerified: true,
    });

    const readerLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'reader@example.com', password: 'Password123!' }),
    });
    const readerCookie = (readerLogin.headers.get('set-cookie') || '').split(';')[0];

    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'blogadmin@example.com', password: 'Password123!' }),
    });
    const adminCookie = (adminLogin.headers.get('set-cookie') || '').split(';')[0];

    // Non-admin rejected from admin blog routes (403)
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/blogs`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(unauthAdmin.status, 403);

    // Public listing returns published articles, Hindi language filter works, categories work
    const listRes = await fetch(`${baseUrl}/api/blogs?page=1&limit=9`).then((r) => r.json());
    assert.equal(listRes.pagination.totalArticles, 9);
    assert.equal(listRes.blogs[0].createdBy, undefined);

    const hiRes = await fetch(`${baseUrl}/api/blogs?language=hi`).then((r) => r.json());
    assert.equal(hiRes.blogs.length, 3);

    const featRes = await fetch(`${baseUrl}/api/blogs/featured`).then((r) => r.json());
    assert.equal(featRes.blog.slug, 'marriage-biodata-format-for-boys');

    // Admin creates draft with unsafe script -> sanitized & hidden from public API
    const createDraftRes = await fetch(`${baseUrl}/api/admin/blogs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: 'Test Draft Safety Article',
        slug: 'test-draft-safety',
        excerpt: 'Testing rich HTML sanitization and draft privacy enforcement.',
        content: '<h2>Safe Heading</h2><p onclick="alert(1)">Clean text</p><script>evil()</script>',
        category: 'matrimonial',
        language: 'en',
        status: 'draft',
      }),
    });
    assert.equal(createDraftRes.status, 201);
    const { blog: draftDoc } = await createDraftRes.json();
    assert.ok(!draftDoc.content.includes('<script>'));
    assert.ok(!draftDoc.content.includes('onclick'));

    const publicDraftCheck = await fetch(`${baseUrl}/api/blogs/test-draft-safety`);
    assert.equal(publicDraftCheck.status, 404);

    // Future scheduled article stays hidden publicly
    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const schedFutureRes = await fetch(`${baseUrl}/api/admin/blogs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: 'Future Scheduled Guide',
        slug: 'future-scheduled-guide',
        excerpt: 'Scheduled for tomorrow so not visible publicly today.',
        content: '<h2>Upcoming</h2><p>Visible tomorrow.</p>',
        category: 'biodata-guides',
        language: 'en',
        status: 'scheduled',
        scheduledAt: futureDate,
      }),
    });
    assert.equal(schedFutureRes.status, 201);
    const futureCheck = await fetch(`${baseUrl}/api/blogs/future-scheduled-guide`);
    assert.equal(futureCheck.status, 404);

    // Due scheduled article auto-publishes & renders publicly
    const pastDate = new Date(Date.now() - 60 * 1000).toISOString();
    const schedDueRes = await fetch(`${baseUrl}/api/admin/blogs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: 'Due Scheduled Guide',
        slug: 'due-scheduled-guide',
        excerpt: 'Scheduled in the past minute so server immediately publishes it.',
        content: '<h2>Due Now</h2><p>Live immediately.</p>',
        category: 'biodata-guides',
        language: 'en',
        status: 'scheduled',
        scheduledAt: pastDate,
      }),
    });
    assert.equal(schedDueRes.status, 201);
    const dueCheck = await fetch(`${baseUrl}/api/blogs/due-scheduled-guide`);
    assert.equal(dueCheck.status, 200);

    // Admin publishes draft -> public 200, renames slug -> old slug returns 301 redirectTo, archives -> 404
    const pubRes = await fetch(`${baseUrl}/api/admin/blogs/${draftDoc._id}/publish`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });
    assert.equal(pubRes.status, 200);

    const pubCheck = await fetch(`${baseUrl}/api/blogs/test-draft-safety`);
    assert.equal(pubCheck.status, 200);

    const renameRes = await fetch(`${baseUrl}/api/admin/blogs/${draftDoc._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ slug: 'test-renamed-safety' }),
    });
    assert.equal(renameRes.status, 200);

    const oldSlugCheck = await fetch(`${baseUrl}/api/blogs/test-draft-safety`);
    assert.equal(oldSlugCheck.status, 301);
    const redirectPayload = await oldSlugCheck.json();
    assert.equal(redirectPayload.redirectTo, 'test-renamed-safety');

    const archiveRes = await fetch(`${baseUrl}/api/admin/blogs/${draftDoc._id}/archive`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });
    assert.equal(archiveRes.status, 200);

    const archivedPublicCheck = await fetch(`${baseUrl}/api/blogs/test-renamed-safety`);
    assert.equal(archivedPublicCheck.status, 404);

    // Duplicate & delete cleanup
    const dupRes = await fetch(`${baseUrl}/api/admin/blogs/${draftDoc._id}/duplicate`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(dupRes.status, 201);
    const { blog: dupDoc } = await dupRes.json();
    assert.equal(dupDoc.status, 'draft');

    const delRes = await fetch(`${baseUrl}/api/admin/blogs/${dupDoc._id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delRes.status, 200);
  });

  it('delivers Review OTP, Help OTP, and Password Reset emails via centralized sendEmail pipeline', async () => {
    // 1. Help OTP + submission -> triggers OTP email + admin notification email
    const helpCodeRes = await fetch(`${baseUrl}/api/trust/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'help.family@example.com', mode: 'help' }),
    });
    assert.equal(helpCodeRes.status, 200);
    const helpCodeBody = await helpCodeRes.json();
    const helpOtp = extractOtp('help.family@example.com');
    assert.match(helpOtp, /^\d{6}$/);

    // Invalid OTP attempt increments attempts, wrong code stays 400
    const badHelp = await fetch(`${baseUrl}/api/trust/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: helpCodeBody.id,
        email: 'help.family@example.com',
        mode: 'help',
        code: '000000',
        topic: 'PDF Download',
        language: 'Hindi',
        message: 'PDF download helper check.',
      }),
    });
    assert.equal(badHelp.status, 400);

    const okHelp = await fetch(`${baseUrl}/api/trust/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: helpCodeBody.id,
        email: 'help.family@example.com',
        mode: 'help',
        code: helpOtp,
        topic: 'PDF Download',
        language: 'Hindi',
        message: 'PDF download helper check.',
      }),
    });
    assert.equal(okHelp.status, 201);

    // 2. Review OTP + pending moderation submission
    const reviewCodeRes = await fetch(`${baseUrl}/api/trust/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'reviewer@example.com', mode: 'review' }),
    });
    assert.equal(reviewCodeRes.status, 200);
    const reviewCodeBody = await reviewCodeRes.json();
    const reviewOtp = extractOtp('reviewer@example.com');
    assert.match(reviewOtp, /^\d{6}$/);

    const okReview = await fetch(`${baseUrl}/api/trust/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: reviewCodeBody.id,
        email: 'reviewer@example.com',
        mode: 'review',
        code: reviewOtp,
        displayName: 'Ananya',
        consent: true,
        message: 'Very easy to create our family biodata PDF.',
      }),
    });
    assert.equal(okReview.status, 201);

    // 3. Password recovery sends reset link and allows password reset
    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'reader@example.com' }),
    });
    assert.equal(forgotRes.status, 200);

    const sinkLines = fs
      .readFileSync(sinkFile, 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    const resetEntry = sinkLines.find(
      (entry) => entry.to === 'reader@example.com' && entry.subject.includes('Password Reset')
    );
    assert.ok(resetEntry);
    const tokenMatch = resetEntry.text.match(/token=([a-f0-9]+)/);
    assert.ok(tokenMatch && tokenMatch[1]);
  });
});
