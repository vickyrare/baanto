import { appConfig } from "@/lib/app-config";

type SendEmailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

type ResendResponse = {
  id?: string;
  message?: string;
  name?: string;
};

export type EmailSendResult = {
  sent: boolean;
  id?: string;
  skippedReason?: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: unknown) {
  return typeof value === "string" && emailPattern.test(value.trim());
}

function resendFromAddress() {
  return process.env.RESEND_FROM_EMAIL || `${appConfig.name} <onboarding@resend.dev>`;
}

export async function sendEmail({ to, subject, text, html }: SendEmailInput): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    return { sent: false, skippedReason: "RESEND_API_KEY is not configured." };
  }

  if (!isValidEmail(to)) {
    return { sent: false, skippedReason: "Recipient email is missing or invalid." };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: resendFromAddress(),
      to: [to.trim()],
      subject,
      text,
      html
    })
  });

  const payload = (await response.json().catch(() => ({}))) as ResendResponse;

  if (!response.ok) {
    throw new Error(payload.message || payload.name || "Resend email could not be sent.");
  }

  return { sent: true, id: payload.id };
}
