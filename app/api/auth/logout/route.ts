import { NextRequest, NextResponse } from "next/server";
import { noStoreRedirect, sameOrigin, writeSession } from "@/lib/dashboard-auth";

export function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new NextResponse("Origem não permitida.", { status: 403, headers: { "Cache-Control": "no-store" } });
  return writeSession(noStoreRedirect(request, "/login"), "", true);
}
