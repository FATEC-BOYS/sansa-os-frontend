import { NextRequest, NextResponse } from "next/server";

const enc = new TextEncoder();
const SESSION_SECONDS = 8 * 60 * 60;
export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-sansa_session" : "sansa_session";
export type DashboardRole = "admin" | "operador";
type Credentials = { username: string; password: string; role: DashboardRole };

export function credentials(): Credentials | null {
  const username = process.env.SANSA_DASHBOARD_USER;
  const password = process.env.SANSA_DASHBOARD_PASSWORD;
  return username && password && password !== "replace-with-a-strong-password" ? { username, password, role: "admin" } : null;
}

export function accounts(): Credentials[] {
  const admin = credentials();
  if (!admin) return [];
  const username = process.env.SANSA_OPERATOR_USER;
  const password = process.env.SANSA_OPERATOR_PASSWORD;
  if (!username || username === admin.username || !password || password.length < 20 || password === admin.password || password.startsWith("replace-with-")) return [admin];
  return [admin, {username, password, role:"operador"}];
}

export async function sessionRole(config: Credentials[], cookie: string | undefined) {
  if (!cookie) return null;
  for (const account of config) if (await validSession(account, cookie)) return account.role;
  return null;
}

export const landing = (role: DashboardRole) => role === "admin" ? "/" : "/operacao";

function equalBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
const canonical = (user: string, password: string) => JSON.stringify([user, password]);
const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value)));

export async function validCredentials(config: Credentials, user: string, password: string) {
  const [expected, supplied] = await Promise.all([digest(canonical(config.username, config.password)), digest(canonical(user, password))]);
  return equalBytes(expected, supplied);
}

export async function validBasic(config: Credentials, header: string | null) {
  if (!header?.startsWith("Basic ") || header.length > 4096) return false;
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(header.slice(6)), c => c.charCodeAt(0)));
    const sep = decoded.indexOf(":");
    return sep >= 0 && await validCredentials(config, decoded.slice(0, sep), decoded.slice(sep + 1));
  } catch {
    return false;
  }
}

async function key(config: Credentials) {
  // Domain separation; rotating either existing credential invalidates sessions.
  // An independent secret can be supplied on the server without exposing it to the browser.
  const source = JSON.stringify(["sansa.dashboard.session.v1", config.username, config.password, config.role, process.env.SANSA_DASHBOARD_SESSION_SECRET ?? ""]);
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(source)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
function fromHex(value: string) {
  return Uint8Array.from(value.match(/../g) ?? [], byte => Number.parseInt(byte, 16));
}

export async function newSession(config: Credentials, now = Math.floor(Date.now() / 1000)) {
  const payload = `v1.${now + SESSION_SECONDS}.${toHex(crypto.getRandomValues(new Uint8Array(16)))}`;
  const mac = await crypto.subtle.sign("HMAC", await key(config), enc.encode(payload));
  return `${payload}.${toHex(new Uint8Array(mac))}`;
}

export async function validSession(config: Credentials, value: string | undefined, now = Math.floor(Date.now() / 1000)) {
  const match = value?.match(/^(v1\.(\d{1,12})\.[0-9a-f]{32})\.([0-9a-f]{64})$/);
  if (!match) return false;
  const expires = Number(match[2]);
  if (expires <= now || expires > now + SESSION_SECONDS) return false;
  return crypto.subtle.verify("HMAC", await key(config), fromHex(match[3]), enc.encode(match[1]));
}

export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host")?.toLowerCase();
  if (!origin || !host) return false;
  try {
    const source = new URL(origin);
    const transport = request.nextUrl.protocol;
    const forwarded = request.headers.get("x-forwarded-proto");
    const protocol = forwarded === "https" || forwarded === "http" ? `${forwarded}:` : transport;
    return source.origin === origin && source.host === host && source.protocol === protocol;
  } catch {
    return false;
  }
}
export function noStoreRedirect(request: NextRequest, location: string, status: 303 | 307 = 303) {
  let url = new URL(location, request.url);
  const host = request.headers.get("host");
  const forwarded = request.headers.get("x-forwarded-proto");
  const protocol = forwarded === "https" || forwarded === "http" ? forwarded : url.protocol.slice(0, -1);
  if (host && /^[a-z0-9.:[\]-]+$/i.test(host)) {
    try {
      // Construct from the external authority: assigning URL.host alone
      // retains the old internal port when Host declares no port.
      url = new URL(location, `${protocol}://${host}`);
    } catch {
      url.protocol = `${protocol}:`;
    }
  } else {
    url.protocol = `${protocol}:`;
  }
  const response = NextResponse.redirect(url, status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
export function writeSession(response: NextResponse, value: string, clear = false, options?: {maxAge: number; sameSite:"lax"}) {
  response.cookies.set(SESSION_COOKIE, value, { maxAge: clear ? 0 : options?.maxAge ?? SESSION_SECONDS, path: "/", httpOnly: true, sameSite: options?.sameSite ?? "strict", secure: process.env.NODE_ENV === "production" || !!options });
  return response;
}

export async function readBoundedForm(request: NextRequest, limit: number) {
  if (!request.body || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let value = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      value += decoder.decode(chunk.value, { stream: true });
    }
    return new URLSearchParams(value + decoder.decode());
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  } finally {
    reader.releaseLock();
  }
}
