const nodemailer = require("nodemailer");

/**
 * Creates and returns configured Nodemailer transporter with connection timeouts.
 * Preserved for local development / explicit SMTP deployments.
 */
function createSmtpTransporter() {
  const user = process.env.EMAIL_USER;
  const rawPass = process.env.EMAIL_PASS;

  if (!user || !rawPass) {
    const err = new Error(
      "Email service configuration missing: EMAIL_USER or EMAIL_PASS environment variable is not defined"
    );
    err.code = "EMAIL_CONFIG_MISSING";
    throw err;
  }

  // Google App Passwords are 16 characters often copied with spaces (e.g. "abcd efgh ijkl mnop")
  const cleanPass = rawPass.replace(/\s+/g, "");
  const host = process.env.EMAIL_HOST || "smtp.gmail.com";
  const port = Number(process.env.EMAIL_PORT) || 587;
  const isGmail = host.includes("gmail") || process.env.EMAIL_SERVICE === "gmail";

  const baseConfig = isGmail
    ? {
        service: "gmail",
        auth: {
          user,
          pass: cleanPass,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      }
    : {
        host,
        port,
        secure: process.env.EMAIL_SECURE === "true" || port === 465,
        auth: {
          user,
          pass: cleanPass,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      };

  return nodemailer.createTransport(baseConfig);
}

/**
 * Resolves sender header for SMTP delivery (`EMAIL_FROM` or legacy `FROM_NAME` / `FROM_EMAIL` / `EMAIL_USER`).
 */
function resolveSmtpFromAddress() {
  if (process.env.EMAIL_FROM && process.env.EMAIL_FROM.trim()) {
    return process.env.EMAIL_FROM.trim();
  }
  const fromName = process.env.FROM_NAME || "Aguaa";
  const fromEmail = process.env.FROM_EMAIL || process.env.EMAIL_USER;
  return `"${fromName}" <${fromEmail}>`;
}

/**
 * Sends a transactional email via Nodemailer SMTP transporter.
 */
async function sendViaSmtp(options) {
  const transporter = createSmtpTransporter();
  const message = {
    from: resolveSmtpFromAddress(),
    to: options.email,
    subject: options.subject,
    text: options.message,
    html: options.html || undefined,
    ...(options.replyTo ? { replyTo: options.replyTo } : {}),
  };

  const info = await transporter.sendMail(message);
  return {
    ...info,
    provider: "smtp",
  };
}

module.exports = {
  createSmtpTransporter,
  resolveSmtpFromAddress,
  sendViaSmtp,
};
