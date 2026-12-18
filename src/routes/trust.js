const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const TrustOtp = require('../models/TrustOtp');
const ContactEnquiry = require('../models/ContactEnquiry');
const {
  getPublicReviews,
  createVerifiedPendingReview,
} = require('../services/reviewService');
const {
  sendEmail,
  getOtpVerificationHtml,
  getContactEnquiryNotificationHtml,
} = require('../utils/sendEmail');

const router = express.Router();

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RESEND_COOLDOWN_MS = 45 * 1000; // 45 seconds
const MAX_OTP_ATTEMPTS = 5;

const ALLOWED_TOPICS = ['Biodata', 'PDF Download', 'Templates', 'Login', 'Privacy', 'Other'];
const ALLOWED_LANGUAGES = ['Hindi', 'English', 'Hinglish'];

const hashOtp = (otp) => {
  const secret = process.env.JWT_SECRET || 'aguaa-trust-secret';
  return crypto.createHmac('sha256', secret).update(String(otp).trim()).digest('hex');
};

const timingSafeEqualHex = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
};

const codeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 10 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many verification code requests. Please wait and try again.' },
});

const submitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 15 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many attempts. Please wait and try again.' },
});

const codeRequestSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address').max(254),
  mode: z.enum(['help', 'review', 'contact']),
});

const submitSchema = z.object({
  id: z.string().trim().min(1, 'Verification ID is required'),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
  email: z.string().trim().email('Please provide a valid email address').max(254),
  mode: z.enum(['help', 'review']),
  message: z.string().trim().min(5, 'Message must be at least 5 characters').max(1500),
  displayName: z.string().trim().max(40).optional(),
  consent: z.union([z.boolean(), z.string()]).optional(),
  publicationConsent: z.union([z.boolean(), z.string()]).optional(),
  rating: z.union([z.number(), z.string(), z.null()]).optional(),
  topic: z.string().trim().max(40).optional(),
  language: z.string().trim().max(20).optional(),
});

/**
 * Verifies and atomically consumes a one-time email OTP.
 * Returns { ok: true, otpRecord } or { ok: false, status, message }.
 */
async function verifyAndConsumeOtp({ id, email, mode, code }) {
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    return { ok: false, status: 400, message: 'Invalid or expired verification code.' };
  }

  const normalizedEmail = String(email || '').trim().toLowerCase();
  const otpDoc = await TrustOtp.findById(id);

  if (!otpDoc || otpDoc.email !== normalizedEmail || otpDoc.mode !== mode) {
    return { ok: false, status: 400, message: 'Invalid or expired verification code.' };
  }

  if (otpDoc.used) {
    return { ok: false, status: 400, message: 'This code has already been used. Request a new code.' };
  }

  if (otpDoc.expiresAt.getTime() < Date.now()) {
    return { ok: false, status: 400, message: 'Verification code expired. Please request a new code.' };
  }

  if (otpDoc.attempts >= (otpDoc.maxAttempts || MAX_OTP_ATTEMPTS)) {
    return { ok: false, status: 429, message: 'Too many invalid attempts. Please request a new code.' };
  }

  const candidateHash = hashOtp(code);
  const matches = timingSafeEqualHex(candidateHash, otpDoc.codeHash);

  if (!matches) {
    const updatedAttempts = otpDoc.attempts + 1;
    await TrustOtp.updateOne({ _id: otpDoc._id }, { $inc: { attempts: 1 } });
    if (updatedAttempts >= (otpDoc.maxAttempts || MAX_OTP_ATTEMPTS)) {
      return { ok: false, status: 429, message: 'Too many invalid attempts. Please request a new code.' };
    }
    return { ok: false, status: 400, message: 'Invalid or expired code. Check it or request a new code.' };
  }

  // Atomic one-time consumption to prevent concurrent reuse
  const consumed = await TrustOtp.findOneAndUpdate(
    {
      _id: otpDoc._id,
      used: false,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: otpDoc.maxAttempts || MAX_OTP_ATTEMPTS },
    },
    { $set: { used: true } },
    { new: true }
  );

  if (!consumed) {
    return { ok: false, status: 400, message: 'Invalid or expired verification code.' };
  }

  return { ok: true, otpRecord: consumed };
}

// ── GET /api/trust/reviews ─ Approved public testimonials (max 15, never expose email)
router.get('/reviews', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const result = await getPublicReviews();
    return res.json(result);
  } catch (err) {
    console.error('[Trust] fetch reviews error:', err.message);
    return res.status(500).json({ message: 'Failed to load reviews' });
  }
});

// ── POST /api/trust/code ─ Generate & email 6-digit OTP
router.post('/code', codeLimiter, async (req, res) => {
  try {
    const parsed = codeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const msg = parsed.error?.issues?.[0]?.message || 'Please enter a valid email address.';
      return res.status(400).json({ message: msg });
    }

    const email = parsed.data.email.toLowerCase();
    const { mode } = parsed.data;

    // Enforce resend cooldown for same email + mode
    const recent = await TrustOtp.findOne({ email, mode }).sort({ createdAt: -1 });
    if (recent && Date.now() - recent.lastSentAt.getTime() < RESEND_COOLDOWN_MS) {
      const waitSecs = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - recent.lastSentAt.getTime())) / 1000);
      return res.status(429).json({
        message: `Please wait ${waitSecs} seconds before requesting another code.`,
        retryAfter: waitSecs,
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = hashOtp(code);

    const otpDoc = await TrustOtp.create({
      email,
      mode,
      codeHash,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      attempts: 0,
      maxAttempts: MAX_OTP_ATTEMPTS,
      used: false,
      lastSentAt: new Date(),
    });

    try {
      await sendEmail({
        email,
        subject: 'Your AGUAA verification code',
        message: `Your AGUAA verification code is ${code}. It is valid for 10 minutes and can only be used once.`,
        html: getOtpVerificationHtml({ code, mode }),
      });
    } catch (mailErr) {
      await TrustOtp.deleteOne({ _id: otpDoc._id }).catch(() => {});
      console.error('[Trust] OTP email delivery error:', mailErr.message);
      return res.status(503).json({
        message: 'Email verification service is temporarily unavailable. Please try again later.',
      });
    }

    return res.status(200).json({
      id: otpDoc._id,
      cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
    });
  } catch (err) {
    console.error('[Trust] /code error:', err.message);
    return res.status(500).json({ message: 'Unable to send verification code.' });
  }
});

// ── POST /api/trust/submit ─ Verify OTP & submit help enquiry or review
router.post('/submit', submitLimiter, async (req, res) => {
  try {
    const parsed = submitSchema.safeParse(req.body);
    if (!parsed.success) {
      const msg = parsed.error?.issues?.[0]?.message || 'Invalid submission.';
      return res.status(400).json({ message: msg });
    }

    const { id, code, mode, message } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    if (mode === 'review') {
      const displayName = (parsed.data.displayName || '').trim();
      const consent =
        parsed.data.consent === true ||
        parsed.data.consent === 'on' ||
        parsed.data.consent === 'true' ||
        parsed.data.publicationConsent === true ||
        parsed.data.publicationConsent === 'on' ||
        parsed.data.publicationConsent === 'true';

      if (!displayName) {
        return res.status(400).json({ message: 'Enter a public display name.' });
      }
      if (message.length > 240) {
        return res.status(400).json({ message: 'Review must be at most 240 characters.' });
      }
      if (!consent) {
        return res.status(400).json({ message: 'Publication consent is required.' });
      }
      const rawRating = parsed.data.rating;
      if (rawRating !== undefined && rawRating !== null && rawRating !== '') {
        const num = Number(rawRating);
        if (!Number.isInteger(num) || num < 1 || num > 5) {
          return res.status(400).json({ message: 'Star rating must be between 1 and 5.' });
        }
      }
    }

    const verification = await verifyAndConsumeOtp({ id, email, mode, code });
    if (!verification.ok) {
      return res.status(verification.status).json({ message: verification.message });
    }

    if (mode === 'review') {
      const { review, duplicate } = await createVerifiedPendingReview({
        displayName: parsed.data.displayName,
        email,
        message,
        rating: parsed.data.rating,
      });

      return res.status(duplicate ? 200 : 201).json({
        ok: true,
        id: review._id,
        status: review.status,
        duplicate,
      });
    }

    // mode === 'help'
    const rawTopic = (parsed.data.topic || 'Other').trim();
    const matchedTopic =
      ALLOWED_TOPICS.find((t) => t.toLowerCase() === rawTopic.toLowerCase()) || 'Other';
    const rawLang = (parsed.data.language || 'English').trim();
    const matchedLang =
      ALLOWED_LANGUAGES.find((l) => l.toLowerCase() === rawLang.toLowerCase()) || 'English';

    const subject = `[Help · ${matchedTopic}] (${matchedLang})`;

    const recentDup = await ContactEnquiry.findOne({
      email,
      subject,
      message,
      createdAt: { $gte: new Date(Date.now() - 60 * 1000) },
    });
    if (recentDup) {
      return res.status(200).json({ ok: true, id: recentDup._id });
    }

    const enquiry = await ContactEnquiry.create({
      name: email.split('@')[0].slice(0, 80) || 'AGUAA User',
      email,
      subject,
      message,
      status: 'New',
    });

    const adminEmailRecipient = process.env.ADMIN_NOTIFICATION_EMAIL || 'digitalyodha98@gmail.com';
    const submissionTime =
      new Date().toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      }) + ' IST';

    try {
      await sendEmail({
        email: adminEmailRecipient,
        subject: `[Aguaa Help] ${matchedTopic} (${matchedLang})`,
        message: `Help enquiry from ${email} (verified)\nTopic: ${matchedTopic}\nReply in: ${matchedLang}\n\n${message}`,
        html: getContactEnquiryNotificationHtml({
          name: enquiry.name,
          email: enquiry.email,
          phone: '',
          subject: enquiry.subject,
          message: enquiry.message,
          submissionTime,
          enquiryId: enquiry._id,
        }),
        replyTo: enquiry.email,
      });
    } catch (mailErr) {
      console.warn('[Trust] Help admin email note:', mailErr.message);
    }

    return res.status(201).json({ ok: true, id: enquiry._id });
  } catch (err) {
    console.error('[Trust] /submit error:', err.message);
    return res.status(500).json({ message: 'Unable to submit request.' });
  }
});

module.exports = router;
module.exports.verifyAndConsumeOtp = verifyAndConsumeOtp;
