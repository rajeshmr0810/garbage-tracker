import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";
import { maskPhone } from "../utils/crypto.js";

function toE164(phone) {
  const raw = String(phone || "").trim();
  if (raw.startsWith("+")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `${env.defaultCountryCode}${digits}`;
  return `+${digits}`;
}

export function getOtpDeliveryStatus() {
  const sms = env.smsProvider;
  const smsConfigured =
    (sms === "twilio" && Boolean(env.twilioAccountSid && env.twilioAuthToken && env.twilioFromNumber)) ||
    (sms === "fast2sms" && Boolean(env.fast2SmsApiKey)) ||
    (sms === "msg91" && Boolean(env.msg91AuthKey && env.msg91TemplateId));
  const emailConfigured = Boolean(env.resendApiKey);

  return {
    smsProvider: sms,
    smsConfigured,
    emailProvider: emailConfigured ? "resend" : "console",
    emailConfigured,
    demoOtpEnabled: env.demoOtpEnabled
  };
}

/**
 * Sends a real SMS OTP using the configured SMS_PROVIDER (twilio | fast2sms | msg91)
 * or logs cleanly to the server console in dev/console mode.
 */
export async function deliverSmsOtp(phone, code, purpose = "verification") {
  const provider = env.smsProvider;
  const masked = maskPhone(phone);
  const message = `Your CleanWard ${purpose} OTP is ${code}. It expires in ${Math.round(env.otpTtlSec / 60)} minutes. Do not share it.`;

  if (provider === "twilio") {
    if (!env.twilioAccountSid || !env.twilioAuthToken || !env.twilioFromNumber) {
      throw new AppError(
        500,
        "Twilio is selected but TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_FROM_NUMBER is missing in .env.",
        "SMS_NOT_CONFIGURED"
      );
    }
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
      env.twilioAccountSid
    )}/Messages.json`;
    const authHeader = Buffer.from(`${env.twilioAccountSid}:${env.twilioAuthToken}`).toString("base64");
    const body = new URLSearchParams({
      To: toE164(phone),
      From: env.twilioFromNumber,
      Body: message
    });

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${authHeader}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: body.toString()
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error("[OTP:twilio] Failed:", res.status, errText);
      throw new AppError(502, "Failed to send SMS OTP via Twilio. Check credentials and recipient number.", "SMS_SEND_FAILED");
    }
    console.log(`[OTP:twilio] Sent ${purpose} OTP to ${masked}`);
    return { delivered: true, channel: "sms", provider: "twilio" };
  }

  if (provider === "fast2sms") {
    if (!env.fast2SmsApiKey) {
      throw new AppError(
        500,
        "Fast2SMS is selected but FAST2SMS_API_KEY is missing in .env.",
        "SMS_NOT_CONFIGURED"
      );
    }
    const digits10 = String(phone).replace(/\D/g, "").slice(-10);
    const bodyPayload =
      env.fast2SmsRoute === "q"
        ? {
            route: "q",
            message,
            numbers: digits10
          }
        : {
            route: "otp",
            variables_values: String(code),
            numbers: digits10
          };
    const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
      method: "POST",
      headers: {
        Authorization: env.fast2SmsApiKey,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify(bodyPayload)
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.return === false) {
      console.error("[OTP:fast2sms] Failed:", res.status, payload);
      const detail =
        Array.isArray(payload?.message) ? payload.message.join(" ") : payload?.message || "";
      throw new AppError(
        502,
        detail ? `Fast2SMS error: ${detail}` : "Failed to send SMS OTP via Fast2SMS. Check API key, Quick API Access toggle, and wallet balance.",
        "SMS_SEND_FAILED"
      );
    }
    console.log(`[OTP:fast2sms] Sent ${purpose} OTP to ${masked}`);
    return { delivered: true, channel: "sms", provider: "fast2sms" };
  }

  if (provider === "msg91") {
    if (!env.msg91AuthKey || !env.msg91TemplateId) {
      throw new AppError(
        500,
        "MSG91 is selected but MSG91_AUTH_KEY or MSG91_TEMPLATE_ID is missing in .env.",
        "SMS_NOT_CONFIGURED"
      );
    }
    const mobile = toE164(phone).replace(/^\+/, "");
    const url = new URL("https://control.msg91.com/api/v5/otp");
    url.searchParams.set("template_id", env.msg91TemplateId);
    url.searchParams.set("mobile", mobile);
    url.searchParams.set("authkey", env.msg91AuthKey);
    url.searchParams.set("otp", String(code));

    const res = await fetch(url.toString(), { method: "POST" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.type === "error") {
      console.error("[OTP:msg91] Failed:", res.status, payload);
      throw new AppError(502, "Failed to send SMS OTP via MSG91. Check credentials and template ID.", "SMS_SEND_FAILED");
    }
    console.log(`[OTP:msg91] Sent ${purpose} OTP to ${masked}`);
    return { delivered: true, channel: "sms", provider: "msg91" };
  }

  // Default console mode (development)
  console.log(
    `[OTP:console] Channel=SMS | Target=${masked} | Purpose=${purpose} | Code=${env.demoOtpEnabled ? code : "******"} (expires in ${env.otpTtlSec}s)`
  );
  return { delivered: false, channel: "console", provider: "console" };
}

/**
 * Sends a real Email OTP via Resend API when RESEND_API_KEY is set,
 * or logs cleanly to the server console in dev mode.
 */
export async function deliverEmailOtp(email, code, purpose = "password reset") {
  if (env.resendApiKey) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: env.emailFrom,
        to: [email],
        subject: `CleanWard ${purpose} OTP: ${code}`,
        html: `<div style="font-family:sans-serif;max-width:460px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 8px;color:#065f46;">CleanWard Verification</h2>
          <p style="margin:0 0 16px;color:#334155;">Use this 6-digit OTP to complete your ${purpose}:</p>
          <div style="font-size:32px;font-weight:800;letter-spacing:6px;background:#ecfdf5;color:#065f46;padding:14px 20px;border-radius:10px;text-align:center;">${code}</div>
          <p style="margin:16px 0 0;font-size:13px;color:#64748b;">This code expires in ${Math.round(env.otpTtlSec / 60)} minutes. If you didn't request this, you can safely ignore this email.</p>
        </div>`
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error("[OTP:resend] Failed:", res.status, errText);
      let detail = "";
      try {
        const parsed = JSON.parse(errText);
        detail = parsed?.message || "";
      } catch {
        detail = errText.slice(0, 180);
      }
      throw new AppError(
        502,
        detail
          ? `Resend error: ${detail}`
          : "Failed to send OTP email via Resend. Check RESEND_API_KEY and EMAIL_FROM.",
        "EMAIL_SEND_FAILED"
      );
    }
    console.log(`[OTP:resend] Sent ${purpose} OTP email to ${email}`);
    return { delivered: true, channel: "email", provider: "resend" };
  }

  console.log(
    `[OTP:console] Channel=EMAIL | Target=${email} | Purpose=${purpose} | Code=${env.demoOtpEnabled ? code : "******"} (expires in ${env.otpTtlSec}s)`
  );
  return { delivered: false, channel: "console", provider: "console" };
}
