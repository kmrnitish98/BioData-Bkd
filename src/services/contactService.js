const crypto = require('crypto');
const ContactEnquiry = require('../models/ContactEnquiry');
const {
  sendEmail,
  getContactEnquiryNotificationHtml,
  getContactConfirmationHtml,
} = require('../utils/sendEmail');

const HELP_TOPICS = [
  'Create Biodata',
  'Edit Biodata',
  'PDF Download',
  'Template Selection',
  'Account & Login',
  'Profile Visibility',
  'Privacy & Safety',
  'Report a Profile',
  'Delete My Account',
  'Technical Issue',
  'Suggestion & Feedback',
  'Other',
];

const LEGACY_TOPIC_ALIASES = {
  biodata: 'Create Biodata',
  'create biodata': 'Create Biodata',
  'edit biodata': 'Edit Biodata',
  'pdf download': 'PDF Download',
  templates: 'Template Selection',
  'template selection': 'Template Selection',
  login: 'Account & Login',
  'account & login': 'Account & Login',
  privacy: 'Privacy & Safety',
  'privacy & safety': 'Privacy & Safety',
  'profile visibility': 'Profile Visibility',
  'report a profile': 'Report a Profile',
  'report issue': 'Technical Issue',
  'delete my account': 'Delete My Account',
  'technical support': 'Technical Issue',
  'technical issue': 'Technical Issue',
  'general inquiry': 'Other',
  'suggestion & feedback': 'Suggestion & Feedback',
  billing: 'Other',
  partnership: 'Other',
  other: 'Other',
};

const ALLOWED_LANGUAGES = ['Hindi', 'English', 'Hinglish'];
const ALLOWED_SOURCES = ['Contact Page', 'Floating Help Widget'];

function normalizeTopic(rawTopic) {
  const clean = String(rawTopic || '').trim();
  if (!clean) return 'Other';
  const exact = HELP_TOPICS.find((t) => t.toLowerCase() === clean.toLowerCase());
  if (exact) return exact;
  return LEGACY_TOPIC_ALIASES[clean.toLowerCase()] || clean.slice(0, 80);
}

function normalizeLanguage(rawLang) {
  const clean = String(rawLang || '').trim();
  return (
    ALLOWED_LANGUAGES.find((l) => l.toLowerCase() === clean.toLowerCase()) || 'English'
  );
}

function normalizeSource(rawSource) {
  const clean = String(rawSource || '').trim();
  return (
    ALLOWED_SOURCES.find((s) => s.toLowerCase() === clean.toLowerCase()) || 'Contact Page'
  );
}

function generateReferenceId() {
  return `AG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function formatIstTime(date = new Date()) {
  return (
    date.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }) + ' IST'
  );
}

/**
 * Shared enquiry persistence + independent admin/user email notification pipeline.
 * Always writes to MongoDB first so email hiccups never lose or duplicate enquiries.
 */
async function createAndNotifyEnquiry({
  name,
  email,
  phone = '',
  topic = 'Other',
  subject,
  preferredLanguage = 'English',
  message,
  emailVerified = false,
  userId = null,
  source = 'Contact Page',
}) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();
  const cleanMessage = String(message || '').trim();
  const cleanTopic = normalizeTopic(topic || subject);
  const cleanLang = normalizeLanguage(preferredLanguage);
  const cleanSource = normalizeSource(source);
  const cleanSubject = String(subject || '').trim() || cleanTopic;

  // Prevent duplicate rapid submissions (same email, subject & message within 60 seconds)
  const recentDuplicate = await ContactEnquiry.findOne({
    email: normalizedEmail,
    subject: cleanSubject,
    message: cleanMessage,
    createdAt: { $gte: new Date(Date.now() - 60 * 1000) },
  });

  if (recentDuplicate) {
    return {
      enquiry: recentDuplicate,
      duplicate: true,
      emailStatus: { adminNotified: false, userConfirmed: false },
    };
  }

  let referenceId = generateReferenceId();
  // Best-effort collision guard
  const exists = await ContactEnquiry.exists({ referenceId });
  if (exists) {
    referenceId = generateReferenceId();
  }

  // 1. Save enquiry to MongoDB FIRST
  const enquiry = await ContactEnquiry.create({
    referenceId,
    name: cleanName,
    email: normalizedEmail,
    phone: cleanPhone,
    topic: cleanTopic,
    subject: cleanSubject,
    preferredLanguage: cleanLang,
    message: cleanMessage,
    emailVerified: Boolean(emailVerified),
    userId: userId || null,
    source: cleanSource,
    status: 'New',
  });

  const submissionTime = formatIstTime(enquiry.createdAt || new Date());
  const emailStatus = { adminNotified: false, userConfirmed: false };

  // 2. Notify configured administrator (failure must never rollback DB save)
  const adminEmailRecipient = process.env.ADMIN_NOTIFICATION_EMAIL || 'digitalyodha98@gmail.com';
  try {
    const adminHtml = getContactEnquiryNotificationHtml({
      name: enquiry.name,
      email: enquiry.email,
      phone: enquiry.phone,
      subject: enquiry.subject,
      topic: enquiry.topic,
      preferredLanguage: enquiry.preferredLanguage,
      source: enquiry.source,
      emailVerified: enquiry.emailVerified,
      message: enquiry.message,
      submissionTime,
      enquiryId: enquiry._id,
      referenceId: enquiry.referenceId,
    });

    const plainText =
      `New AGUAA Support Enquiry (${enquiry.referenceId})\n\n` +
      `Source: ${enquiry.source}\n` +
      `From: ${enquiry.name} <${enquiry.email}>${enquiry.emailVerified ? ' (Verified)' : ''}\n` +
      `Phone: ${enquiry.phone || 'Not provided'}\n` +
      `Topic: ${enquiry.topic}\n` +
      `Preferred Reply Language: ${enquiry.preferredLanguage}\n` +
      `Time: ${submissionTime}\n` +
      `Reference ID: ${enquiry.referenceId}\n\n` +
      `Message:\n${enquiry.message}\n`;

    await sendEmail({
      email: adminEmailRecipient,
      subject: `[AGUAA Support · ${enquiry.referenceId}] ${enquiry.topic} (${enquiry.preferredLanguage}) — ${enquiry.name}`,
      message: plainText,
      html: adminHtml,
      replyTo: enquiry.email,
    });
    emailStatus.adminNotified = true;
  } catch (err) {
    console.error('[Contact] Admin email delivery note (enquiry safely saved):', err.message);
  }

  // 3. Send confirmation email to verified user (failure must never rollback DB save)
  if (enquiry.emailVerified) {
    try {
      const confirmHtml = getContactConfirmationHtml({
        name: enquiry.name,
        referenceId: enquiry.referenceId,
        topic: enquiry.topic,
        preferredLanguage: enquiry.preferredLanguage,
        message: enquiry.message,
      });

      const confirmText =
        enquiry.preferredLanguage === 'Hindi'
          ? `नमस्ते ${enquiry.name},\n\nआपका संदेश हमें सफलतापूर्वक मिल गया है।\nसंदर्भ आईडी (Reference ID): ${enquiry.referenceId}\nविषय: ${enquiry.topic}\n\nहम जल्द से जल्द आपके सवाल का जवाब इसी ईमेल पर देंगे।\nकृपया पासवर्ड, OTP या आधार जैसी निजी जानकारी साझा न करें।\n\n— AGUAA सहायता टीम (https://myaguaa.in)`
          : `Hello ${enquiry.name},\n\nThank you for contacting AGUAA. We have received your message.\nReference ID: ${enquiry.referenceId}\nTopic: ${enquiry.topic}\nPreferred Language: ${enquiry.preferredLanguage}\n\nOur team will review your message and reply to this email as soon as possible.\nPlease do not share passwords, OTPs, or Aadhaar numbers.\n\n— AGUAA Support Team (https://myaguaa.in)`;

      await sendEmail({
        email: enquiry.email,
        subject:
          enquiry.preferredLanguage === 'Hindi'
            ? `AGUAA सहायता: आपका संदेश प्राप्त हुआ (${enquiry.referenceId})`
            : `We received your message — ${enquiry.referenceId} | AGUAA Support`,
        message: confirmText,
        html: confirmHtml,
      });
      emailStatus.userConfirmed = true;
    } catch (err) {
      console.error('[Contact] User confirmation email note (enquiry safely saved):', err.message);
    }
  }

  return { enquiry, duplicate: false, emailStatus };
}

module.exports = {
  HELP_TOPICS,
  ALLOWED_LANGUAGES,
  ALLOWED_SOURCES,
  normalizeTopic,
  normalizeLanguage,
  normalizeSource,
  generateReferenceId,
  createAndNotifyEnquiry,
};
