import { processStripeEvent, type StripeEvent } from "@/server/orders";
import { verifyStripeSignature } from "@/server/stripe";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const payload = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !verifyStripeSignature(payload, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }
  try {
    const event = JSON.parse(payload) as StripeEvent;
    const result = await processStripeEvent(event);
    return NextResponse.json({ received: true, result });
  } catch {
    return NextResponse.json(
      { error: "Webhook processing failed." },
      { status: 500 },
    );
  }
}
