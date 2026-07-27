import { commerceConfiguration } from "@/server/config";
import { createPhysicalPrintOrder } from "@/server/orders";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

export async function POST(request: Request) {
  if (!commerceConfiguration().physical.ready) {
    return NextResponse.json(
      { error: "Physical ordering requires Supabase setup." },
      { status: 503 },
    );
  }
  try {
    const result = await createPhysicalPrintOrder(await request.json());
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const message =
      error instanceof ZodError
        ? (error.issues[0]?.message ?? "Please check the request fields.")
        : error instanceof Error
          ? error.message
          : "The request could not be saved.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
