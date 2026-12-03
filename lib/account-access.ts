import { type DashboardRole } from "./dashboard-auth";

const text = new TextEncoder();
const bytes = new TextDecoder();
export const OIDC_TX_COOKIE = process.env.NODE_ENV === "production" ? "__Host-sansa_oidc_tx" : "sansa_oidc_tx";
export const OIDC_SESSION_SECONDS = 60 * 60;
export const OIDC_TX_SECONDS = 300;
export const oidcMode = () => process.env.SANSA_AUTH_MODE === "oidc";

export function oidcSettings() {
  const issuer = process.env.SANSA_OIDC_ISSUER;
  const origin = process.env.SANSA_OIDC_SITE_ORIGIN;
  const id = process.env.SANSA_OIDC_CLIENT_ID;
  const clientSecret = process.env.SANSA_OIDC_CLIENT_SECRET;
  const secret = process.env.SANSA_OIDC_SESSION_SECRET;
  const acr = process.env.SANSA_OIDC_MFA_ACR;
  if (!issuer || !origin || !id || !clientSecret || !secret || !/^[a-f0-9]{64}$/i.test(secret) || !acr) return null;
  try {
    const provider = new URL(issuer);
    const site = new URL(origin);
    if (provider.protocol !== "https:" || provider.username || provider.password || provider.search || provider.hash) return null;
    if (site.protocol !== "https:" || site.origin !== origin) return null;
    const raw: unknown = JSON.parse(process.env.SANSA_OIDC_ROLES_JSON ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const permissions = new Map<string, DashboardRole>();
    for (const [sub, role] of Object.entries(raw)) {
      if (!sub || sub.length > 255 || (role !== "admin" && role !== "operador")) return null;
      permissions.set(sub, role);
    }
    if (![...permissions.values()].includes("admin")) return null;
    return {issuer, origin, id, clientSecret, secret, acr, permissions};
  } catch {
    return null;
  }
}
type Settings = NonNullable<ReturnType<typeof oidcSettings>>;
type Purpose = "flow" | "session";

function base64url(value: Uint8Array) {
  return btoa(String.fromCharCode(...value)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")), c=>c.charCodeAt(0));
}
async function signingKey(settings: Settings) {
  return crypto.subtle.importKey("raw", text.encode(settings.secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign","verify"]);
}
export async function seal(settings: Settings, purpose: Purpose, data: Record<string, unknown>, ttl: number) {
  const serialized = base64url(text.encode(JSON.stringify({data,exp:Math.floor(Date.now()/1000)+ttl})));
  const digest = await crypto.subtle.sign("HMAC", await signingKey(settings), text.encode(`sansa:oidc:${purpose}:${serialized}`));
  return `${serialized}.${base64url(new Uint8Array(digest))}`;
}
export async function unseal(settings: Settings, purpose: Purpose, token: string | undefined) {
  const match = token?.match(/^([\w-]{1,3000})\.([\w-]{43})$/);
  if (!match) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await signingKey(settings), decode(match[2]), text.encode(`sansa:oidc:${purpose}:${match[1]}`));
    if (!valid) return null;
    const {exp,data} = JSON.parse(bytes.decode(decode(match[1])));
    if (!Number.isSafeInteger(exp) || exp <= Math.floor(Date.now()/1000) || typeof data !== "object" || !data || Array.isArray(data)) return null;
    return data as Record<string, unknown>;
  } catch { return null; }
}
export function roleForClaims(settings: Settings, claims: {sub?: unknown; acr?: unknown} | undefined) {
  if (!claims || claims.acr !== settings.acr || typeof claims.sub !== "string") return null;
  return settings.permissions.get(claims.sub) ?? null;
}
export async function oidcSessionRole(token: string | undefined) {
  const settings = oidcSettings();
  if (!settings) return null;
  const data = await unseal(settings, "session", token);
  return typeof data?.subject === "string" && data.issuer === settings.issuer && data.acr === settings.acr ? settings.permissions.get(data.subject) ?? null : null;
}
