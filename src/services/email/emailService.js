const fs = require("fs");
const { sendViaResend, sanitizeEmailError } = require("./resendProvider");
const { sendViaSmtp } = require("./smtpProvider");

/**
 * Resolves the configured transactional email provider.
 * Explicit `EMAIL_PROVIDER` (`resend` | `smtp` | `gmail`) takes precedence;
 * otherwise selects `resend` when `RESEND_API_KEY` is configured and falls back to `smtp`.
 */
function resolveEmailProvider() {
  const explicit = String(process.env.EMAIL_PROVIDER || "")
    .trim()
    .toLowerCase();

  if (explicit === "resend") return "resend";
  if (explicit === "smtp" || explicit === "gmail") return "smtp";

  if (explicit) {
    const err = new Error(
      `Unsupported EMAIL_PROVIDER "${explicit}". Supported providers: resend, smtp`
    );
    err.code = "EMAIL_PROVIDER_INVALID";
    throw err;
  }

  if (process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim()) {
    return "resend";
  }

  return "smtp";
}

/**
 * Centralized transactional email dispatcher.
 * - Preserves `EMAIL_TEST_SINK_FILE` strictly outside production for isolated E2E tests.
 * - Routes production / HTTPS delivery cleanly to Resend (`EMAIL_PROVIDER=resend`).
 * - Preserves Gmail/SMTP transport for local development (`EMAIL_PROVIDER=smtp`).
 * - Never logs API keys, passwords, or raw authorization secrets.
 */
async function sendMail(options, deps = {}) {
  if (process.env.NODE_ENV !== "production" && process.env.EMAIL_TEST_SINK_FILE) {
    const entry = JSON.stringify({
      to: options.email,
      subject: options.subject,
      text: options.message || "",
      html: Boolean(options.html),
      replyTo: options.replyTo || undefined,
      ts: new Date().toISOString(),
    });
    fs.appendFileSync(process.env.EMAIL_TEST_SINK_FILE, entry + "\n", "utf8");
    return { provider: "test-sink", messageId: `mock-${Date.now()}`, accepted: [options.email] };
  }

  let provider = "unknown";
  try {
    provider = resolveEmailProvider();
    if (provider === "resend") {
      return await sendViaResend(options, deps);
    }
    return await sendViaSmtp(options);
  } catch (error) {
    const safeMsg = sanitizeEmailError(error?.message || "Email delivery failed");
    if (error && typeof error === "object") {
      error.message = safeMsg;
    }
    console.error(`[Email] Delivery error (${provider}):`, safeMsg);
    throw error;
  }
}

module.exports = {
  sendMail,
  resolveEmailProvider,
  sanitizeEmailError,
};
