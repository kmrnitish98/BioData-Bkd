const express = require('express');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { verifyAndConsumeOtp } = require('./trust');
const { createAndNotifyEnquiry } = require('../services/contactService');

const router = express.Router();

// ── Rate limiter: max 10 submissions per 15 minutes per IP ────────────────────
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 10 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Too many contact requests from this IP. Please try again after 15 minutes.',
  },
});

// ── Validation schema (matches frontend exactly: min 10, max 1500) ───────────
const contactSchema = z.object({
  name: z
    .string({ required_error: 'Full name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name cannot exceed 100 characters'),
  email: z
    .string({ required_error: 'Email address is required' })
    .trim()
    .email('Please enter a valid email address')
    .max(120, 'Email cannot exceed 120 characters'),
  phone: z
    .string()
    .trim()
    .max(25, 'Phone number cannot exceed 25 characters')
    .refine(
      (val) => !val || /^\+?[\d\s\-()]{7,15}$/.test(val),
      'Please enter a valid phone number'
    )
    .optional()
    .or(z.literal('')),
  topic: z.string().trim().max(80).optional(),
  subject: z.string().trim().max(150).optional(),
  preferredLanguage: z.enum(['Hindi', 'English', 'Hinglish']).optional(),
  message: z
    .string({ required_error: 'Message is required' })
    .trim()
    .min(10, 'Message must be at least 10 characters')
    .max(1500, 'Message cannot exceed 1500 characters'),
  source: z.enum(['Contact Page', 'Floating Help Widget']).optional(),
  // Required for guest users, unverified accounts, or email changes.
  // Never bypassed by client-provided flags.
  verificationId: z.string().trim().optional().or(z.literal('')),
  code: z.string().trim().optional().or(z.literal('')),
  // Honeypot fields for anti-spam bots
  website: z.string().optional(),
  honeypot: z.string().optional(),
});

/**
 * Optionally resolves an authenticated user strictly from server-verified JWT + MongoDB.
 * Returns null for guests or invalid/expired tokens without failing the request.
 */
async function tryResolveAuthenticatedUser(req) {
  let token;
  if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  } else if (req.headers.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }
  if (!token || !process.env.JWT_SECRET) return null;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded?.id) return null;
    const user = await User.findById(decoded.id).select('_id email emailVerified isDisabled');
    if (!user || user.isDisabled) return null;
    return user;
  } catch {
    return null;
  }
}

// ── POST /api/contact ─ Submit contact enquiry (server-verified email or OTP) ──
router.post('/', contactLimiter, async (req, res) => {
  try {
    const parseResult = contactSchema.safeParse(req.body);

    if (!parseResult.success) {
      const issues = parseResult.error.issues || parseResult.error.errors || [];
      const errorMsg = issues[0]?.message || 'Invalid form submission';
      const fieldErrors =
        typeof parseResult.error.flatten === 'function' ? parseResult.error.flatten().fieldErrors : {};
      return res.status(400).json({ message: errorMsg, errors: fieldErrors });
    }

    const {
      name,
      email,
      phone,
      topic,
      subject,
      preferredLanguage,
      message,
      source,
      verificationId,
      code,
      website,
      honeypot,
    } = parseResult.data;

    // Require at least one of topic or subject
    const chosenTopic = (topic || subject || '').trim();
    if (!chosenTopic || chosenTopic.length < 2) {
      return res.status(400).json({ message: 'Please select a help topic.' });
    }

    // Spam honeypot detection: bots fill hidden inputs
    if (website || honeypot) {
      console.warn('[Contact] Honeypot triggered, silently dropping bot submission');
      return res.status(200).json({
        success: true,
        ok: true,
        message: 'Thank you for reaching out. Your message has been received.',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Server-side verified account check (never trust client flags)
    const authUser = await tryResolveAuthenticatedUser(req);
    const serverVerifiedSameEmail = Boolean(
      authUser &&
      authUser.emailVerified === true &&
      String(authUser.email || '').trim().toLowerCase() === normalizedEmail
    );

    if (!serverVerifiedSameEmail) {
      // Guest user, unverified account, or changed email => strict OTP verification required
      if (!verificationId || !code || !/^\d{6}$/.test(code)) {
        return res.status(400).json({
          message: 'Email verification is required. Please enter the 6-digit code sent to your email.',
        });
      }
      const verification = await verifyAndConsumeOtp({
        id: verificationId,
        email: normalizedEmail,
        mode: 'contact',
        code,
      });
      if (!verification.ok) {
        return res.status(verification.status).json({ message: verification.message });
      }
    }

    const { enquiry, duplicate, emailStatus } = await createAndNotifyEnquiry({
      name,
      email: normalizedEmail,
      phone,
      topic: chosenTopic,
      subject: (subject || chosenTopic).trim(),
      preferredLanguage: preferredLanguage || 'English',
      message,
      emailVerified: true,
      userId: authUser ? authUser._id : null,
      source: source || 'Contact Page',
    });

    return res.status(duplicate ? 200 : 201).json({
      success: true,
      ok: true,
      duplicate,
      message: duplicate
        ? 'Your message has already been received. Our team will reply by email soon.'
        : 'Thank you for contacting us. Your message has been received.',
      enquiryId: enquiry._id,
      referenceId: enquiry.referenceId || String(enquiry._id).slice(-8).toUpperCase(),
      emailVerified: true,
      emailStatus,
    });
  } catch (err) {
    console.error('[Contact] Submission error:', err.message);
    return res.status(500).json({
      message: 'Failed to process contact enquiry. Please try again later.',
    });
  }
});

module.exports = router;
