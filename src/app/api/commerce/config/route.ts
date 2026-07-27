import { publicCommerceConfiguration } from "@/server/config";
import { NextResponse } from "next/server";

export function GET() {
  return NextResponse.json(publicCommerceConfiguration());
}
