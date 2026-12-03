import { NextRequest, NextResponse } from "next/server";
import { accounts, landing, noStoreRedirect, SESSION_COOKIE, validBasic } from "@/lib/dashboard-auth";

import { oidcMode } from "@/lib/account-access";
import { accessConfigured, accessOrigin, accessRole } from "@/lib/sansa-access";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/auth/session" || path === "/api/auth/logout" || path === "/api/auth/oidc/iniciar" || path === "/api/auth/oidc/retorno" || path === "/sansa-login-art.svg") {
    return NextResponse.next();
  }
  const federated = oidcMode();
  const api = path === "/api" || path.startsWith("/api/");
  const reject = (status: number) => NextResponse.json({ error: status === 503 ? "Acesso indisponível" : "Acesso não autorizado" }, {status, headers: {"Cache-Control": "no-store"}});
  if (!accessConfigured()) {
    if (!federated && process.env.NODE_ENV === "development") return NextResponse.next();
    return api ? reject(503) : noStoreRedirect(request, "/login?estado=indisponivel", 307);
  }
  const role = await accessRole(request.cookies.get(SESSION_COOKIE)?.value);
  const basic = !federated && api && !role && await validBasic(accounts()[0], request.headers.get("authorization"));
  if (!role && !basic) return api ? reject(401) : noStoreRedirect(request, "/login", 307);
  if (role === "operador" && (api ? !(path === "/api/operacao/rascunho" && request.method === "POST") : path !== "/operacao")) {
    return api ? reject(403) : noStoreRedirect(request, landing(role), 307);
  }
  if (api && !["GET", "HEAD", "OPTIONS"].includes(request.method) && (role || request.headers.has("origin")) && !accessOrigin(request)) return reject(403);
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
