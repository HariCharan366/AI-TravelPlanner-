import fs from "fs/promises";
import path from "path";
import { Resend } from "resend";
import { getServerEnv } from "@/lib/env";

export interface EmailMessageRecord {
  to: string;
  subject: string;
  actionUrl: string;
  kind: "verification" | "password-reset";
  sentAt: string;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function writeDevOutbox(record: EmailMessageRecord): Promise<void> {
  const env = getServerEnv();
  const isLocalHost =
    env.APP_URL.startsWith("http://localhost") || env.APP_URL.startsWith("http://127.0.0.1");
  if (env.NODE_ENV === "production" && !(isLocalHost && env.E2E_OUTBOX_PATH)) {
    return;
  }

  const targetPath =
    env.E2E_OUTBOX_PATH || path.join(process.cwd(), ".tmp", "e2e-email-outbox.json");
  await fs.mkdir(/*turbopackIgnore: true*/ path.dirname(targetPath), { recursive: true });

  let existing: EmailMessageRecord[] = [];
  try {
    const raw = await fs.readFile(/*turbopackIgnore: true*/ targetPath, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      existing = parsed;
    }
  } catch {
    existing = [];
  }

  existing.push(record);
  // Keep latest 50 local messages
  const trimmed = existing.slice(-50);
  await fs.writeFile(/*turbopackIgnore: true*/ targetPath, JSON.stringify(trimmed, null, 2), "utf8");
}

async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  actionUrl: string;
  kind: "verification" | "password-reset";
}): Promise<void> {
  const env = getServerEnv();

  if (env.EMAIL_PROVIDER === "resend") {
    if (!env.RESEND_API_KEY) {
      throw new Error(
        "EMAIL_PROVIDER is set to 'resend', but RESEND_API_KEY is missing in environment configuration."
      );
    }
    const resend = new Resend(env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: env.EMAIL_FROM,
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
    });
    if (error) {
      throw new Error(`Email delivery failed via Resend: ${error.message}`);
    }
    return;
  }

  const isLocalHost =
    env.APP_URL.startsWith("http://localhost") || env.APP_URL.startsWith("http://127.0.0.1");

  if (env.NODE_ENV === "production" && !isLocalHost) {
    throw new Error(
      "EMAIL_PROVIDER=console is not permitted in production. Configure EMAIL_PROVIDER=resend with RESEND_API_KEY."
    );
  }

  // Local development & automated E2E mode only
  await writeDevOutbox({
    to: params.to,
    subject: params.subject,
    actionUrl: params.actionUrl,
    kind: params.kind,
    sentAt: new Date().toISOString(),
  });
  console.info(
    `[TravelMate Dev Mailer] ${params.kind} email prepared for ${params.to}: ${params.actionUrl}`
  );
}

export async function sendVerificationEmail(params: {
  to: string;
  name: string;
  token: string;
}): Promise<void> {
  const env = getServerEnv();
  const verifyUrl = `${env.APP_URL.replace(/\/$/, "")}/verify-email?token=${encodeURIComponent(params.token)}`;
  const safeName = escapeHtml(params.name);

  await sendEmail({
    to: params.to,
    subject: "Verify your TravelMate AI email address",
    actionUrl: verifyUrl,
    kind: "verification",
    text: `Hello ${params.name},\n\nVerify your TravelMate AI account by opening this link (valid for 24 hours):\n${verifyUrl}\n\nIf you did not create an account, you can ignore this message.`,
    html: `
      <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
        <h2 style="margin-bottom: 12px;">Verify your TravelMate AI email</h2>
        <p>Hi ${safeName},</p>
        <p>Please confirm your email address so you can generate, save, and manage trips in TravelMate AI.</p>
        <p style="margin: 24px 0;">
          <a href="${verifyUrl}" style="background: #0f766e; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; display: inline-block; font-weight: 600;">
            Verify Email Address
          </a>
        </p>
        <p style="font-size: 13px; color: #475569;">This verification link expires in 24 hours and can only be used once.</p>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  token: string;
}): Promise<void> {
  const env = getServerEnv();
  const resetUrl = `${env.APP_URL.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(params.token)}`;
  const safeName = escapeHtml(params.name);

  await sendEmail({
    to: params.to,
    subject: "Reset your TravelMate AI password",
    actionUrl: resetUrl,
    kind: "password-reset",
    text: `Hello ${params.name},\n\nReset your TravelMate AI password using this single-use link (valid for 1 hour):\n${resetUrl}\n\nIf you did not request a password reset, you can safely ignore this message.`,
    html: `
      <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
        <h2 style="margin-bottom: 12px;">Reset your TravelMate AI password</h2>
        <p>Hi ${safeName},</p>
        <p>We received a request to reset your password. Click below to choose a new password:</p>
        <p style="margin: 24px 0;">
          <a href="${resetUrl}" style="background: #0f766e; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; display: inline-block; font-weight: 600;">
            Reset Password
          </a>
        </p>
        <p style="font-size: 13px; color: #475569;">This link expires in 1 hour and works once. All existing sessions will be signed out after your password changes.</p>
      </div>
    `,
  });
}
