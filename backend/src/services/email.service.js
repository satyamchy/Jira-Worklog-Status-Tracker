import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";
import { env } from "../config/env.js";
function getSesClient() {
    if (!env.AWS_REGION || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
        throw new Error("AWS SES credentials are missing. Set AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY.");
    }
    return new SESClient({
        region: env.AWS_REGION,
        credentials: {
            accessKeyId: env.AWS_ACCESS_KEY_ID,
            secretAccessKey: env.AWS_SECRET_ACCESS_KEY
        }
    });
}
/** Plain-text content for the missing-log reminder (used for SES send + DB audit trail). */
export function getMissingLogReminderEmailContent(params) {
    const subject = `Reminder: Missing Jira work log for ${params.dateLabel}`;
    const body = [
        `Hi ${params.userName},`,
        "",
        `You do not appear to have a Jira work log for ${params.dateLabel}.`,
        "Please update your Jira work log to keep reporting accurate.",
        "",
        "Thanks"
    ].join("\n");
    return { subject, body };
}

export async function sendMissingLogReminderEmail(params) {
    if (!env.SES_FROM_EMAIL) {
        throw new Error("SES_FROM_EMAIL is missing.");
    }
    const { subject, body } = getMissingLogReminderEmailContent(params);
    const ses = getSesClient();
    await ses.send(new SendEmailCommand({
        Source: env.SES_FROM_EMAIL,
        Destination: { ToAddresses: [params.toEmail] },
        Message: {
            Subject: { Data: subject },
            Body: { Text: { Data: body } }
        }
    }));
}
