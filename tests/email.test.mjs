import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { sendMail, resolveEmailProvider, sanitizeEmailError } = require('../src/services/email/emailService');
const {
  DEFAULT_RESEND_API_URL,
  resolveResendFromAddress,
} = require('../src/services/email/resendProvider');
const {
  getPasswordResetHtml,
  getContactEnquiryNotificationHtml,
  getOtpVerificationHtml,
} = require('../src/utils/sendEmail');

const ENV_KEYS = [
  'NODE_ENV',
  'EMAIL_PROVIDER',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'FROM_NAME',
  'FROM_EMAIL',
  'EMAIL_USER',
  'EMAIL_PASS',
  'EMAIL_TIMEOUT_MS',
  'EMAIL_TEST_SINK_FILE',
  'RESEND_API_URL',
];

let savedEnv = {};

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe('Centralized Email Service & Resend HTTPS Provider', () => {
  it('resolves provider correctly across explicit, Resend key, and SMTP defaults', () => {
    assert.equal(resolveEmailProvider(), 'smtp');

    process.env.RESEND_API_KEY = 're_mock_unit_key_123';
    assert.equal(resolveEmailProvider(), 'resend');

    process.env.EMAIL_PROVIDER = 'smtp';
    assert.equal(resolveEmailProvider(), 'smtp');

    process.env.EMAIL_PROVIDER = 'resend';
    assert.equal(resolveEmailProvider(), 'resend');

    process.env.EMAIL_PROVIDER = 'gmail';
    assert.equal(resolveEmailProvider(), 'smtp');

    process.env.EMAIL_PROVIDER = 'invalid-provider';
    assert.throws(() => resolveEmailProvider(), /Unsupported EMAIL_PROVIDER/);
  });

  it('sends transactional email via Resend HTTPS API with expected headers and payload', async () => {
    process.env.NODE_ENV = 'production';
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_test_secret_token_abc123';
    process.env.EMAIL_FROM = 'AGUAA <noreply@myaguaa.in>';

    let capturedUrl = '';
    let capturedOpts = null;
    const mockFetch = async (url, opts) => {
      capturedUrl = url;
      capturedOpts = opts;
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'email_12345' }),
      };
    };

    const result = await sendMail(
      {
        email: 'family@example.com',
        subject: 'Your AGUAA verification code',
        message: 'Your AGUAA verification code is 654321.',
        html: getOtpVerificationHtml({ code: '654321', mode: 'review' }),
        replyTo: 'reply@example.com',
      },
      { fetchImpl: mockFetch }
    );

    assert.equal(result.provider, 'resend');
    assert.equal(result.messageId, 'email_12345');
    assert.deepEqual(result.accepted, ['family@example.com']);
    assert.equal(capturedUrl, DEFAULT_RESEND_API_URL);
    assert.equal(capturedOpts.method, 'POST');
    assert.equal(capturedOpts.headers.Authorization, 'Bearer re_test_secret_token_abc123');
    assert.equal(capturedOpts.headers['Content-Type'], 'application/json');

    const payload = JSON.parse(capturedOpts.body);
    assert.equal(payload.from, 'AGUAA <noreply@myaguaa.in>');
    assert.deepEqual(payload.to, ['family@example.com']);
    assert.equal(payload.subject, 'Your AGUAA verification code');
    assert.match(payload.html, /654321/);
    assert.equal(payload.reply_to, 'reply@example.com');
  });

  it('rejects missing RESEND_API_KEY or EMAIL_FROM cleanly without hanging', async () => {
    process.env.NODE_ENV = 'production';
    process.env.EMAIL_PROVIDER = 'resend';

    await assert.rejects(
      () =>
        sendMail({
          email: 'user@example.com',
          subject: 'Test',
          message: 'Body',
        }),
      /RESEND_API_KEY/
    );

    process.env.RESEND_API_KEY = 're_test_secret_token_abc123';
    assert.throws(() => resolveResendFromAddress(), /EMAIL_FROM/);
  });

  it('redacts API keys and bearer tokens from Resend API errors and diagnostic logs', async () => {
    process.env.NODE_ENV = 'production';
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_ultra_secret_987654';
    process.env.EMAIL_FROM = 'AGUAA <noreply@myaguaa.in>';

    const logged = [];
    const origError = console.error;
    console.error = (...args) => logged.push(args.join(' '));

    try {
      const failingFetch = async () => ({
        ok: false,
        status: 403,
        json: async () => ({
          message: 'Invalid token re_ultra_secret_987654 with Bearer secret_bearer_xyz',
        }),
      });

      await assert.rejects(
        () =>
          sendMail(
            { email: 'user@example.com', subject: 'OTP', message: '123456' },
            { fetchImpl: failingFetch }
          ),
        (err) => {
          assert.equal(err.code, 'EMAIL_PROVIDER_ERROR');
          assert.equal(err.statusCode, 403);
          assert.equal(err.message.includes('re_ultra_secret_987654'), false);
          assert.equal(err.message.includes('secret_bearer_xyz'), false);
          assert.match(err.message, /\[REDACTED\]/);
          return true;
        }
      );

      const joinedLogs = logged.join('\n');
      assert.equal(joinedLogs.includes('re_ultra_secret_987654'), false);
      assert.match(joinedLogs, /Delivery error \(resend\)/);
      assert.equal(
        sanitizeEmailError('Failed with Bearer abc.123 and re_live_999'),
        'Failed with Bearer [REDACTED] and [REDACTED]'
      );
    } finally {
      console.error = origError;
    }
  });

  it('aborts cleanly on timeout via AbortController', async () => {
    process.env.NODE_ENV = 'production';
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_timeout_key_123';
    process.env.EMAIL_FROM = 'AGUAA <noreply@myaguaa.in>';

    const slowFetch = (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });

    await assert.rejects(
      () =>
        sendMail(
          { email: 'user@example.com', subject: 'Reset', message: 'Link' },
          { fetchImpl: slowFetch, timeoutMs: 30 }
        ),
      (err) => err.code === 'EMAIL_TIMEOUT' && /timed out/i.test(err.message)
    );
  });

  it('uses EMAIL_TEST_SINK_FILE strictly outside production and ignores it in production', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aguaa-email-sink-'));
    const sinkPath = path.join(tmpDir, 'sink.jsonl');

    try {
      process.env.NODE_ENV = 'development';
      process.env.EMAIL_TEST_SINK_FILE = sinkPath;

      const devRes = await sendMail({
        email: 'dev@example.com',
        subject: 'Help Verification',
        message: 'OTP 112233',
      });
      assert.equal(devRes.provider, 'test-sink');
      assert.match(fs.readFileSync(sinkPath, 'utf8'), /112233/);

      // Even if EMAIL_TEST_SINK_FILE is accidentally set in production, production bypasses it
      process.env.NODE_ENV = 'production';
      process.env.EMAIL_PROVIDER = 'resend';
      process.env.RESEND_API_KEY = 're_prod_bypass_check_123';
      process.env.EMAIL_FROM = 'AGUAA <noreply@myaguaa.in>';

      let calledResend = false;
      const prodRes = await sendMail(
        { email: 'prod@example.com', subject: 'Live OTP', message: 'OTP 445566' },
        {
          fetchImpl: async () => {
            calledResend = true;
            return { ok: true, status: 200, json: async () => ({ id: 'prod_1' }) };
          },
        }
      );
      assert.equal(calledResend, true);
      assert.equal(prodRes.provider, 'resend');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('preserves existing password reset, contact enquiry, and OTP HTML templates', () => {
    const resetHtml = getPasswordResetHtml({ name: 'Asha', resetUrl: 'https://myaguaa.in/reset-password?token=abc' });
    assert.match(resetHtml, /Password Reset Request/);
    assert.match(resetHtml, /https:\/\/myaguaa\.in\/reset-password\?token=abc/);

    const contactHtml = getContactEnquiryNotificationHtml({
      name: 'Rohit',
      email: 'rohit@example.com',
      phone: '9876543210',
      subject: 'PDF Issue',
      message: 'Need assistance',
      submissionTime: '18 Dec 2026',
      enquiryId: 'enq_1',
    });
    assert.match(contactHtml, /New Contact Enquiry/);
    assert.match(contactHtml, /Rohit/);

    const otpHtml = getOtpVerificationHtml({ code: '778899', mode: 'help' });
    assert.match(otpHtml, /778899/);
    assert.match(otpHtml, /Email Verification Code/);
  });
});
