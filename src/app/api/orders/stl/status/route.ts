import { commerceConfiguration } from "@/server/config";
import { digitalOrderStatus } from "@/server/orders";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  if (!commerceConfiguration().digital.checkoutReady) {
    return NextResponse.json({ status: "setup_required" }, { status: 503 });
  }
  const sessionId = new URL(request.url).searchParams.get("session_id");
  if (!sessionId || !sessionId.startsWith("cs_")) {
    return NextResponse.json({ status: "invalid" }, { status: 400 });
  }
  try {
    const result = await digitalOrderStatus(sessionId);
    return NextResponse.json(result, {
      status: result.status === "unpaid" ? 403 : 200,
    });
  } catch {
    return NextResponse.json({ status: "processing" }, { status: 202 });
  }
}
