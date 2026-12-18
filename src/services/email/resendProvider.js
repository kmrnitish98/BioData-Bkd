const DEFAULT_RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_TIMEOUT_MS = 10000;

/**
 * Redacts API tokens and bearer credentials from any diagnostic text before logging/throwing.
 */
function sanitizeEmailError(rawMessage = "") {
  let msg = String(rawMessage || "Unknown email provider error");
  if (process.env.RESEND_API_KEY) {
    msg = msg.split(process.env.RESEND_API_KEY).join("[REDACTED]");
  }
  if (process.env.EMAIL_PASS) {
    msg = msg.split(process.env.EMAIL_PASS).join("[REDACTED]");
  }
  msg = msg
    .replace(/\bre_[A-Za-z0-9_-]+\b/g, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
  return msg;
}

/**
 * Resolves sender header cleanly for Resend HTTPS delivery.
 */
function resolveResendFromAddress() {
  if (process.env.EMAIL_FROM && process.env.EMAIL_FROM.trim()) {
    return process.env.EMAIL_FROM.trim();
  }
  if (process.env.FROM_EMAIL && process.env.FROM_EMAIL.trim()) {
    const name = (process.env.FROM_NAME || "AGUAA").trim();
    return `${name} <${process.env.FROM_EMAIL.trim()}>`;
  }
  const err = new Error(
    "Email service configuration missing: EMAIL_FROM environment variable is not defined for Resend"
  );
  err.code = "EMAIL_CONFIG_MISSING";
  throw err;
}

/**
 * Sends a transactional email via Resend HTTPS REST API (`POST /emails`) on port 443.
 * @param {{ email: string, subject: string, message?: string, html?: string, replyTo?: string }} options
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, apiUrl?: string }} [deps]
 */
async function sendViaResend(options, deps = {}) {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) {
    const err = new Error(
      "Email service configuration missing: RESEND_API_KEY environment variable is not defined"
    );
    err.code = "EMAIL_CONFIG_MISSING";
    throw err;
  }

  if (!options || !options.email || !options.subject) {
    const err = new Error("Invalid email payload: recipient email and subject are required");
    err.code = "EMAIL_PAYLOAD_INVALID";
    throw err;
  }

  const from = resolveResendFromAddress();
  const fetchFn = deps.fetchImpl || global.fetch;
  if (typeof fetchFn !== "function") {
    const err = new Error("HTTP fetch client is unavailable for Resend delivery");
    err.code = "EMAIL_RUNTIME_ERROR";
    throw err;
  }

  const timeoutMs = Number(deps.timeoutMs ?? process.env.EMAIL_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const apiUrl = deps.apiUrl || process.env.RESEND_API_URL || DEFAULT_RESEND_API_URL;

  const body = {
    from,
    to: Array.isArray(options.email) ? options.email : [String(options.email).trim()],
    subject: String(options.subject),
    ...(options.message ? { text: String(options.message) } : {}),
    ...(options.html ? { html: String(options.html) } : {}),
    ...(options.replyTo ? { reply_to: String(options.replyTo).trim() } : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const upstreamMessage =
        data?.message || data?.error?.message || data?.name || `HTTP ${response.status}`;
      const err = new Error(
        sanitizeEmailError(`Resend API error (${response.status}): ${upstreamMessage}`)
      );
      err.code = "EMAIL_PROVIDER_ERROR";
      err.statusCode = response.status;
      throw err;
    }

    return {
      provider: "resend",
      messageId: data?.id || `resend-${Date.now()}`,
      accepted: body.to,
    };
  } catch (err) {
    if (err?.name === "AbortError") {
      const timeoutErr = new Error(`Resend API request timed out after ${timeoutMs}ms`);
      timeoutErr.code = "EMAIL_TIMEOUT";
      throw timeoutErr;
    }
    err.message = sanitizeEmailError(err.message);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  sendViaResend,
  resolveResendFromAddress,
  sanitizeEmailError,
  DEFAULT_RESEND_API_URL,
  DEFAULT_TIMEOUT_MS,
};
