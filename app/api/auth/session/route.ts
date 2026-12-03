import { NextRequest, NextResponse } from "next/server";
import { accounts, landing, newSession, noStoreRedirect, sameOrigin, readBoundedForm, validCredentials, writeSession } from "@/lib/dashboard-auth";

import { oidcMode } from "@/lib/account-access";

export async function POST(request: NextRequest) {
  if (oidcMode()) return new NextResponse(null,{status:404});
  if (!sameOrigin(request)) return new NextResponse("Origem não permitida.", { status: 403, headers: { "Cache-Control": "no-store" } });
  const config = accounts();
  if (!config.length) return noStoreRedirect(request, "/login?estado=indisponivel");
  const form = await readBoundedForm(request, 4096);
  const user = form?.get("usuario");
  const password = form?.get("senha");
  if (!user || !password) return noStoreRedirect(request, "/login?estado=invalido");
  const matches = await Promise.all(config.map(account => validCredentials(account, user, password)));
  const account = config[matches.indexOf(true)];
  if (!account) return noStoreRedirect(request, "/login?estado=invalido");
  return writeSession(noStoreRedirect(request, landing(account.role)), await newSession(account));
}
