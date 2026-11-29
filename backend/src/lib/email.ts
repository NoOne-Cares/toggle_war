import { Resend } from "resend";
import { env } from "@/config/env";
import { logger } from "@/lib/logger";

const resend = env.email.resendApiKey ? new Resend(env.email.resendApiKey) : null;

export async function sendEmail(to: string, subject: string, body: string): Promise<void> {
  if (!resend) {
    logger.warn(`RESEND_API_KEY not set — logging email instead of sending. To: ${to}, Subject: ${subject}`);
    logger.info(body);
    return;
  }

  const { error } = await resend.emails.send({
    from: env.email.fromAddress,
    to,
    subject,
    text: body,
  });

  if (error) {
    throw new Error(`Failed to send email: ${error.message}`);
  }
}
