import { createHmac, timingSafeEqual } from "node:crypto";

export const STL_PRICE_CENTS = 999;
export const STL_CURRENCY = "usd";

export interface StripeCheckoutSession {
  id: string;
  url?: string;
  payment_status?: string;
  payment_intent?: string | null;
  customer_details?: { email?: string | null };
  metadata?: Record<string, string>;
}

function signatureParts(header: string) {
  const values = header.split(",").map((part) => part.split("="));
  return {
    timestamp: values.find(([key]) => key === "t")?.[1],
    signatures: values
      .filter(([key]) => key === "v1")
      .map(([, value]) => value),
  };
}

export function verifyStripeSignature(
  payload: string,
  header: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const { timestamp, signatures } = signatureParts(header);
  if (!timestamp || !signatures.length) return false;
  const parsedTimestamp = Number(timestamp);
  if (
    !Number.isFinite(parsedTimestamp) ||
    Math.abs(nowSeconds - parsedTimestamp) > 300
  ) {
    return false;
  }
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected);
  return signatures.some((signature) => {
    const candidate = Buffer.from(signature);
    return (
      candidate.length === expectedBuffer.length &&
      timingSafeEqual(candidate, expectedBuffer)
    );
  });
}

async function stripeRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) throw new Error("Stripe server configuration is missing.");
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${secret}`,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const result = (await response.json()) as T & {
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(
      result.error?.message ?? `Stripe request failed (${response.status}).`,
    );
  }
  return result;
}

export async function createStripeCheckoutSession(input: {
  orderId: string;
  orderNumber: string;
  email: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<StripeCheckoutSession> {
  const priceId = process.env.STRIPE_STL_PRICE_ID;
  if (!priceId) throw new Error("Stripe Price ID is missing.");
  const body = new URLSearchParams({
    mode: "payment",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    customer_email: input.email,
    client_reference_id: input.orderId,
    "metadata[order_id]": input.orderId,
    "metadata[order_number]": input.orderNumber,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
  });
  return stripeRequest<StripeCheckoutSession>("/checkout/sessions", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
}

export function retrieveStripeCheckoutSession(
  sessionId: string,
): Promise<StripeCheckoutSession> {
  return stripeRequest(`/checkout/sessions/${encodeURIComponent(sessionId)}`);
}
