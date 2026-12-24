import { createHmac } from "node:crypto";
import { APIError } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { z } from "zod";

const emailSchema = z.string().trim().max(254).email().toLowerCase();

function digest(key: string, purpose: string, text: string) {
  return createHmac("sha256", key).update(`commons:${purpose}:${text}`).digest("hex");
}

export const disabledOtpPaths = [
  "/email-otp/check-verification-otp", "/email-otp/verify-email",
  "/email-otp/request-password-reset", "/email-otp/reset-password",
  "/forget-password/email-otp", "/email-otp/request-email-change", "/email-otp/change-email",
];

// All replicas share this mailbox cooldown. Use the verification table's primary
// key for atomic admission and its standard expiry cleanup for stale entries.
export async function admitEmailCode(
  db: { query(text: string, values: unknown[]): Promise<{ rows: Record<string, unknown>[] }> },
  secret: string,
  body: { email?: unknown; type?: unknown },
) {
  const parsed = emailSchema.safeParse(body?.email);
  if (body?.type !== "sign-in" || !parsed.success) {
    throw new APIError("BAD_REQUEST", { message: "Enter a valid email address." });
  }
  const email = parsed.data;
  const key = digest(secret, "code-limit", email);
  await db.query('delete from verification where id=$1 and "expiresAt" <= now()', [key]);
  const nonce = crypto.randomUUID();
  const accepted = await db.query(
    `insert into verification (id,identifier,value,"expiresAt") values ($1,$2,$4,$3)
     on conflict (id) do update set value=verification.value returning value`,
    [key, `code-limit-${key}`, new Date(Date.now() + 60_000), nonce],
  );
  if (accepted.rows[0]?.value !== nonce) {
    throw new APIError("TOO_MANY_REQUESTS", { message: "Wait a minute before requesting another code." });
  }
  // The plugin stores by identifier, which isn't unique on existing databases.
  // Never allow an older code to become valid again after consuming a resend.
  await db.query("delete from verification where identifier=$1", [`sign-in-otp-${email}`]);
  return email;
}

export function emailCodePlugin(from: string) {
  return emailOTP({
    otpLength: 8,
    expiresIn: 300,
    allowedAttempts: 5,
    rateLimit: { window: 60, max: 6 },
    storeOTP: { hash: async code => digest(process.env.BETTER_AUTH_SECRET!, "email-code", code) },
    // First use creates a verified account through the normal workspace and
    // welcome credit hooks. Existing accounts keep their linked providers.
    disableSignUp: false,
    async sendVerificationOTP({ email, otp, type }) {
      const key = process.env.RESEND_API_KEY;
      if (type !== "sign-in" || !key) throw new Error("Sign-in email unavailable");
      const result = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from,
          to: [email],
          subject: "Your Agent Commons sign-in code",
          text: `Your Agent Commons sign-in code is ${otp}. It expires in five minutes. Never share this code. If you did not request it, ignore this email.`,
          html: `<h1>Sign in to Agent Commons</h1>
            <p>Enter this code within five minutes.</p>
            <p style="font: bold 28px monospace; letter-spacing: 5px">${otp}</p>
            <p>Never share this code. If you did not ask for it, you can ignore this email.</p>`,
        }),
      });
      if (!result.ok) throw new Error("Sign-in email unavailable");
    },
  });
}
