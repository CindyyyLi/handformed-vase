import { digitalCheckoutRequestSchema } from "@/orders/schemas";
import { commerceConfiguration } from "@/server/config";
import { createDigitalCheckout } from "@/server/orders";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

export async function POST(request: Request) {
  if (!commerceConfiguration().digital.checkoutReady) {
    return NextResponse.json(
      { error: "STL checkout requires Stripe Test Mode and Supabase setup." },
      { status: 503 },
    );
  }
  try {
    const input = digitalCheckoutRequestSchema.parse(await request.json());
    return NextResponse.json(await createDigitalCheckout(input), {
      status: 201,
    });
  } catch (error) {
    const message =
      error instanceof ZodError
        ? (error.issues[0]?.message ?? "Please check the checkout fields.")
        : error instanceof Error
          ? error.message
          : "Checkout could not be started.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
