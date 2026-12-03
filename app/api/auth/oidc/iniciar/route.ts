import { NextRequest, NextResponse } from "next/server";
import { oidcMode, oidcSettings, OIDC_TX_COOKIE, OIDC_TX_SECONDS, seal } from "@/lib/account-access";
import { begin, configuration } from "@/lib/sansa-oidc";

export async function POST(request: NextRequest) {
  if (!oidcMode()) return new NextResponse(null,{status:404});
  const settings = oidcSettings();
  if (!settings || request.headers.get("origin") !== settings.origin) return new NextResponse(null,{status:403});
  try {
    const {url,flow} = await begin(await configuration(settings), settings);
    const response = NextResponse.redirect(url,303);
    response.headers.set("Cache-Control","no-store");
    response.cookies.set(OIDC_TX_COOKIE, await seal(settings,"flow",flow,OIDC_TX_SECONDS), {httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:OIDC_TX_SECONDS});
    return response;
  } catch {
    const response = NextResponse.redirect(new URL("/login?estado=provedor", settings.origin),303);
    response.headers.set("Cache-Control","no-store");
    return response;
  }
}
