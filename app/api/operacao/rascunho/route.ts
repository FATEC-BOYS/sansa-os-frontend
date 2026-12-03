import { accessOrigin, accessRole } from "@/lib/sansa-access";
import { NextRequest, NextResponse } from "next/server";
import { noStoreRedirect, readBoundedForm, SESSION_COOKIE } from "@/lib/dashboard-auth";
import { backendFetch } from "@/lib/server-api";

export async function POST(request: NextRequest) {
  const role = await accessRole(request.cookies.get(SESSION_COOKIE)?.value);
  if (!role || !accessOrigin(request)) return new NextResponse(null, {status:403});
  try {
    const input = await readBoundedForm(request, 24000);
    if (!input) return noStoreRedirect(request, "/operacao?estado=erro");
    const title = input.get("titulo")?.trim();
    const summary = input.get("resumo")?.trim();
    const content = input.get("conteudo")?.trim();
    if (!title || title.length < 3 || title.length > 160 || !summary || summary.length < 5 || summary.length > 500 || !content || content.length > 2000) return noStoreRedirect(request, "/operacao?estado=erro");
    // Always a new internal draft: no user-controllable status, channel, or target.
    const result = await backendFetch("/api/approvals", {method:"POST", body:JSON.stringify({agent:"operations", kind:"internal_note", title, summary, content})});
    return noStoreRedirect(request, result.ok ? "/operacao?estado=registrado" : "/operacao?estado=erro");
  } catch {
    return noStoreRedirect(request, "/operacao?estado=erro");
  }
}
