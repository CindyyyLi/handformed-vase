export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
}

export interface EmailService {
  send(message: EmailMessage): Promise<void>;
}

export const resendEmailService: EmailService = {
  async send(message) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) throw new Error("Email configuration is missing.");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, ...message }),
    });
    if (!response.ok)
      throw new Error(`Email delivery failed (${response.status}).`);
  },
};

export function customerQuoteEmail(orderNumber: string): EmailMessage {
  return {
    to: "",
    subject: `Print request ${orderNumber} received`,
    html: `<p>We saved your Handformed print request <strong>${orderNumber}</strong>.</p><p>We will review the design and email a manual quote and payment instructions. No payment has been taken.</p>`,
  };
}

export function adminOrderEmail(
  orderNumber: string,
  kind: "physical" | "fulfillment_error",
): EmailMessage {
  return {
    to: process.env.ADMIN_ORDER_EMAIL ?? "",
    subject:
      kind === "physical"
        ? `New physical print request ${orderNumber}`
        : `STL fulfillment error ${orderNumber}`,
    html: `<p>Handformed order <strong>${orderNumber}</strong> requires attention.</p>`,
  };
}
