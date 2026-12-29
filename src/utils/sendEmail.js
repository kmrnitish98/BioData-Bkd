const { sendMail, resolveEmailProvider } = require("../services/email/emailService");

/**
 * Dispatches a transactional email through the centralized email provider service
 * (Resend HTTPS API in production, Gmail/SMTP locally, or non-prod test sink).
 * @param {{ email: string, subject: string, message?: string, html?: string, replyTo?: string }} options
 */
const sendEmail = async (options) => sendMail(options);

/**
 * Generates an elegant, responsive HTML email template for password reset
 * @param {{ name?: string, resetUrl: string }} params
 * @returns {string} HTML string
 */
const getPasswordResetHtml = ({ name, resetUrl }) => {
  const greetingName = name ? ` ${name}` : "";
  const currentYear = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Your Password - Aguaa</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0d0000; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f3f4f6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #0d0000; padding: 40px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 560px; background: linear-gradient(145deg, #1f0202 0%, #100000 100%); border: 1px solid #4a0d0d; border-radius: 18px; overflow: hidden; box-shadow: 0 12px 36px rgba(0,0,0,0.85);">
          <!-- Header -->
          <tr>
            <td align="center" style="padding: 34px 28px 24px; border-bottom: 1px solid #380808; background: linear-gradient(180deg, #360202 0%, #1a0101 100%);">
              <h1 style="margin: 0; color: #d4af37; font-size: 26px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase;">AGUAA</h1>
              <p style="margin: 6px 0 0; color: #bca16d; font-size: 12px; letter-spacing: 1.5px; text-transform: uppercase;">Marriage Biodata Maker</p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding: 34px 32px 28px;">
              <h2 style="margin: 0 0 16px; color: #ffffff; font-size: 20px; font-weight: 600;">Password Reset Request</h2>
              <p style="margin: 0 0 18px; color: #d1d5db; font-size: 15px; line-height: 1.6;">
                Hello${greetingName},
              </p>
              <p style="margin: 0 0 24px; color: #d1d5db; font-size: 15px; line-height: 1.6;">
                We received a request to reset the password for your Aguaa account. Click the button below to choose your new password:
              </p>
              
              <!-- CTA Button -->
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 28px auto;">
                <tr>
                  <td align="center" style="border-radius: 10px; background: linear-gradient(135deg, #b8860b 0%, #8c5d0f 100%); box-shadow: 0 4px 16px rgba(184, 134, 11, 0.4);">
                    <a href="${resetUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 14px 34px; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 600; letter-spacing: 0.5px;">
                      Reset Password
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 26px 0 8px; color: #9ca3af; font-size: 13px; line-height: 1.5;">
                Or copy and paste this link into your web browser:
              </p>
              <p style="margin: 0 0 24px; word-break: break-all; font-size: 13px; line-height: 1.4;">
                <a href="${resetUrl}" target="_blank" rel="noopener noreferrer" style="color: #d4af37; text-decoration: underline;">
                  ${resetUrl}
                </a>
              </p>

              <!-- Expiry Alert -->
              <div style="background-color: rgba(92, 24, 24, 0.4); border-left: 3px solid #d4af37; padding: 12px 16px; border-radius: 6px; margin: 24px 0;">
                <p style="margin: 0; color: #fef3c7; font-size: 13px; line-height: 1.5;">
                  ⏱ <strong>Note:</strong> This link is valid for <strong>15 minutes</strong> and can only be used once.
                </p>
              </div>

              <p style="margin: 0; color: #9ca3af; font-size: 13px; line-height: 1.5;">
                If you did not request this change, please ignore this email. Your password will remain unchanged and your account is secure.
              </p>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td align="center" style="padding: 22px 28px; border-top: 1px solid #290606; background-color: #0a0000;">
              <p style="margin: 0; color: #6b7280; font-size: 12px; line-height: 1.5;">
                © ${currentYear} Aguaa • Marriage Biodata Maker. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

/**
 * Escapes HTML characters to prevent HTML injection in email bodies
 */
const escapeHtml = (str) => {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

/**
 * Generates an elegant, responsive HTML email template for admin contact enquiry notifications
 * @param {{ name: string, email: string, phone?: string, subject: string, message: string, submissionTime: string, enquiryId?: string }} params
 * @returns {string} HTML string
 */
const getContactEnquiryNotificationHtml = ({
  name,
  email,
  phone,
  subject,
  topic,
  preferredLanguage,
  source,
  emailVerified,
  message,
  submissionTime,
  enquiryId,
  referenceId,
}) => {
  const currentYear = new Date().getFullYear();
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safePhone = escapeHtml(phone || "Not provided");
  const safeSubject = escapeHtml(topic || subject);
  const safeLang = escapeHtml(preferredLanguage || "English");
  const safeSource = escapeHtml(source || "Contact Page");
  const safeMessage = escapeHtml(message).replace(/\n/g, "<br/>");
  const safeTime = escapeHtml(submissionTime);
  const safeRef = referenceId ? escapeHtml(String(referenceId)) : "";
  const safeId = enquiryId ? escapeHtml(String(enquiryId)) : "";
  const verifiedBadge = emailVerified
    ? ' <span style="display:inline-block;margin-left:6px;padding:1px 7px;border-radius:10px;background:#14532d;color:#bbf7d0;font-size:10px;font-weight:700;">VERIFIED</span>'
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Contact Enquiry - Aguaa</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0d0000; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f3f4f6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #0d0000; padding: 40px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background: linear-gradient(145deg, #1f0202 0%, #100000 100%); border: 1px solid #4a0d0d; border-radius: 18px; overflow: hidden; box-shadow: 0 12px 36px rgba(0,0,0,0.85);">
          <!-- Header -->
          <tr>
            <td align="center" style="padding: 30px 28px 22px; border-bottom: 1px solid #380808; background: linear-gradient(180deg, #360202 0%, #1a0101 100%);">
              <h1 style="margin: 0; color: #d4af37; font-size: 24px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase;">AGUAA</h1>
              <p style="margin: 4px 0 0; color: #bca16d; font-size: 11px; letter-spacing: 1.5px; text-transform: uppercase;">New Contact Enquiry</p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding: 30px 32px 24px;">
              <h2 style="margin: 0 0 18px; color: #ffffff; font-size: 19px; font-weight: 600;">
                You received a new message from the website contact form
              </h2>
              
              <!-- Sender Details Card -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background: rgba(42, 6, 6, 0.5); border: 1px solid #421010; border-radius: 10px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="6">
                      <tr>
                        <td width="30%" style="color: #bca16d; font-size: 13px; font-weight: 600;">From:</td>
                        <td style="color: #ffffff; font-size: 14px; font-weight: 600;">${safeName}</td>
                      </tr>
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Email:</td>
                        <td style="color: #f3f4f6; font-size: 13px;">
                          <a href="mailto:${safeEmail}" style="color: #d4af37; text-decoration: none;">${safeEmail}</a>${verifiedBadge}
                        </td>
                      </tr>
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Phone:</td>
                        <td style="color: #f3f4f6; font-size: 13px;">${safePhone}</td>
                      </tr>
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Topic:</td>
                        <td style="color: #fef3c7; font-size: 13px; font-weight: 600;">${safeSubject}</td>
                      </tr>
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Reply Language:</td>
                        <td style="color: #f3f4f6; font-size: 13px;">${safeLang}</td>
                      </tr>
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Source:</td>
                        <td style="color: #f3f4f6; font-size: 13px;">${safeSource}</td>
                      </tr>
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Submitted:</td>
                        <td style="color: #9ca3af; font-size: 12px;">${safeTime}</td>
                      </tr>
                      ${safeRef ? `
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Reference ID:</td>
                        <td style="color: #f7d78e; font-size: 13px; font-family: monospace; font-weight: 700;">${safeRef}</td>
                      </tr>` : ""}
                      ${safeId ? `
                      <tr>
                        <td style="color: #bca16d; font-size: 13px; font-weight: 600;">Enquiry ID:</td>
                        <td style="color: #9ca3af; font-size: 12px; font-family: monospace;">${safeId}</td>
                      </tr>` : ""}
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Message Body -->
              <div style="margin-bottom: 24px;">
                <p style="margin: 0 0 8px; color: #d4af37; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Message Content:</p>
                <div style="background-color: #0b0202; border: 1px solid #380808; border-left: 3px solid #d4af37; border-radius: 8px; padding: 16px 18px; color: #e5e7eb; font-size: 14px; line-height: 1.6;">
                  ${safeMessage}
                </div>
              </div>

              <!-- Quick Reply CTA -->
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 24px 0 10px;">
                <tr>
                  <td align="center" style="border-radius: 8px; background: linear-gradient(135deg, #b8860b 0%, #8c5d0f 100%);">
                    <a href="mailto:${safeEmail}?subject=Re:%20${encodeURIComponent(subject)}%20—%20Aguaa" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 12px 28px; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600;">
                      Reply via Email to ${safeName}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td align="center" style="padding: 18px 24px; border-top: 1px solid #290606; background-color: #0a0000;">
              <p style="margin: 0; color: #6b7280; font-size: 11px; line-height: 1.5;">
                This is an automated notification from the Aguaa Biodata website.
                <br>© ${currentYear} Aguaa • Marriage Biodata Maker.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const getOtpVerificationHtml = ({ code, mode = "help" }) => {
  const safeCode = escapeHtml(code);
  const label =
    mode === "review"
      ? "submit your review on AGUAA"
      : mode === "contact"
      ? "send your contact enquiry to AGUAA"
      : "send your support question to AGUAA";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AGUAA Verification Code</title>
</head>
<body style="margin:0;padding:0;background:#1a060e;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fff8ee;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:480px;background:#2b0a17;border:1px solid #8a6434;border-radius:16px;padding:28px;">
          <tr>
            <td align="center">
              <p style="margin:0 0 8px;color:#f3cb78;font-size:12px;letter-spacing:2px;text-transform:uppercase;">AGUAA</p>
              <h1 style="margin:0 0 14px;font-size:22px;color:#ffffff;">Email Verification Code</h1>
              <p style="margin:0 0 20px;color:#f2dfda;font-size:14px;line-height:1.6;">
                Use the 6-digit code below to ${label}. This code is valid for 10 minutes and can only be used once.
              </p>
              <div style="display:inline-block;padding:14px 26px;border-radius:12px;background:#140309;border:1px solid #d4a017;color:#ffde8a;font-size:28px;font-weight:700;letter-spacing:6px;">
                ${safeCode}
              </div>
              <p style="margin:20px 0 0;color:#cbb3b8;font-size:12px;">
                If you did not request this code, you can safely ignore this email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const getContactConfirmationHtml = ({
  name,
  referenceId,
  topic = "General Help",
  preferredLanguage = "English",
  message = "",
}) => {
  const currentYear = new Date().getFullYear();
  const safeName = escapeHtml(name || "User");
  const safeRef = escapeHtml(referenceId || "");
  const safeTopic = escapeHtml(topic);
  const safeLang = escapeHtml(preferredLanguage);
  const previewMsg = escapeHtml(String(message || "").slice(0, 500)).replace(/\n/g, "<br/>");
  const isHindi = preferredLanguage === "Hindi";

  return `<!DOCTYPE html>
<html lang="${isHindi ? "hi" : "en"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AGUAA Support Confirmation</title>
</head>
<body style="margin:0;padding:0;background-color:#f8eedf;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans Devanagari',sans-serif;color:#403536;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8eedf;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;background-color:#ffffff;border:1px solid #d9b568;border-radius:16px;overflow:hidden;">
          <tr>
            <td align="center" style="padding:26px 24px;background:linear-gradient(135deg,#35101c 0%,#681b35 100%);border-bottom:2px solid #d9b568;">
              <h1 style="margin:0;color:#f7d78e;font-size:24px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">AGUAA</h1>
              <p style="margin:6px 0 0;color:#fffaf2;font-size:12px;letter-spacing:1.2px;text-transform:uppercase;">Help &amp; Support Confirmation</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 24px;">
              <h2 style="margin:0 0 10px;color:#481426;font-size:20px;font-weight:700;">
                ${isHindi ? "आपका संदेश सफलतापूर्वक प्राप्त हुआ!" : "We Received Your Message!"}
              </h2>
              <p style="margin:0 0 16px;color:#403536;font-size:15px;line-height:1.6;">
                ${isHindi ? `नमस्ते ${safeName},` : `Hello ${safeName},`}
              </p>
              <p style="margin:0 0 20px;color:#403536;font-size:14px;line-height:1.65;">
                ${
                  isHindi
                    ? "AGUAA से संपर्क करने के लिए धन्यवाद। हमारी टीम जल्द से जल्द आपके सवाल का जवाब इसी ईमेल पर देगी।"
                    : "Thank you for contacting AGUAA. Our team will review your message and reply to this email as soon as possible."
                }
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fffaf2;border:1px solid #e7d19f;border-radius:12px;margin-bottom:20px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <p style="margin:0 0 6px;font-size:11px;font-weight:700;color:#70615b;letter-spacing:1px;text-transform:uppercase;">Reference ID</p>
                    <p style="margin:0 0 12px;font-size:18px;font-weight:700;color:#481426;font-family:monospace;">${safeRef}</p>
                    <p style="margin:0;font-size:13px;color:#403536;"><strong>Topic:</strong> ${safeTopic} &nbsp;|&nbsp; <strong>Reply Language:</strong> ${safeLang}</p>
                  </td>
                </tr>
              </table>

              ${previewMsg ? `
              <div style="margin-bottom:20px;padding:12px 14px;border-left:3px solid #d9b568;background:#fffaf2;border-radius:6px;">
                <p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#70615b;text-transform:uppercase;">Your Message</p>
                <p style="margin:0;font-size:13px;color:#403536;line-height:1.55;">${previewMsg}</p>
              </div>` : ""}

              <p style="margin:0;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:12px;color:#7f1d1d;line-height:1.5;">
                ${
                  isHindi
                    ? "सुरक्षा सूचना: कृपया ईमेल के जवाब में अपना पासवर्ड, OTP या आधार नंबर साझा न करें।"
                    : "Safety notice: Please do not share passwords, OTPs, or Aadhaar numbers in your reply."
                }
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:16px 24px;background:#fffaf2;border-top:1px solid #eadcc6;">
              <p style="margin:0;font-size:12px;color:#70615b;">
                © ${currentYear} AGUAA • <a href="https://myaguaa.in" style="color:#681b35;text-decoration:none;font-weight:600;">myaguaa.in</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

module.exports = sendEmail;
module.exports.sendEmail = sendEmail;
module.exports.resolveEmailProvider = resolveEmailProvider;
module.exports.getPasswordResetHtml = getPasswordResetHtml;
module.exports.getContactEnquiryNotificationHtml = getContactEnquiryNotificationHtml;
module.exports.getContactConfirmationHtml = getContactConfirmationHtml;
module.exports.getOtpVerificationHtml = getOtpVerificationHtml;
