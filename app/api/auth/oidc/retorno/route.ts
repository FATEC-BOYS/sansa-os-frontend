import { NextRequest, NextResponse } from "next/server";
import { oidcMode, oidcSettings, OIDC_SESSION_SECONDS, OIDC_TX_COOKIE, roleForClaims, seal, unseal } from "@/lib/account-access";
import { landing, writeSession } from "@/lib/dashboard-auth";
import { configuration, finish } from "@/lib/sansa-oidc";

export async function GET(request: NextRequest) {
  if (!oidcMode()) return new NextResponse(null,{status:404});
  const settings = oidcSettings();
  if (!settings) return new NextResponse(null,{status:503});
  const respond = (path: string) => {
    const response = NextResponse.redirect(new URL(path, settings.origin),303);
    response.headers.set("Cache-Control","no-store");
    response.headers.set("Referrer-Policy","no-referrer");
    response.cookies.set(OIDC_TX_COOKIE,"",{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:0});
    return response;
  };
  const flow = await unseal(settings,"flow",request.cookies.get(OIDC_TX_COOKIE)?.value);
  if (!flow) return respond("/login?estado=provedor");
  try {
    const claims = await finish(await configuration(settings),settings,request.nextUrl.search,flow);
    const role = roleForClaims(settings,claims);
    if (!role || !claims) return respond("/login?estado=provedor");
    const session = await seal(settings,"session",{subject:claims.sub,issuer:settings.issuer,acr:settings.acr},OIDC_SESSION_SECONDS);
    return writeSession(respond(landing(role)),session,false,{maxAge:OIDC_SESSION_SECONDS,sameSite:"lax"});
  } catch {
    return respond("/login?estado=provedor");
  }
}
