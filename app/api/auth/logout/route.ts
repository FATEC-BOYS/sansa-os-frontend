import { NextRequest, NextResponse } from "next/server";
import { noStoreRedirect, writeSession } from "@/lib/dashboard-auth";

import { accessOrigin } from "@/lib/sansa-access";

export function POST(request: NextRequest) {
  if (!accessOrigin(request)) return new NextResponse("Origem não permitida.", { status: 403, headers: { "Cache-Control": "no-store" } });
  return writeSession(noStoreRedirect(request, "/login"), "", true);
}
