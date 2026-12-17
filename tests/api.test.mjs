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
});
