import type { NextRequest } from "next/server";
import { accounts, sameOrigin, sessionRole } from "./dashboard-auth";
import { oidcMode, oidcSessionRole, oidcSettings } from "./account-access";

export const accessConfigured = () => oidcMode() ? !!oidcSettings() : accounts().length > 0;
export const accessRole = (value: string | undefined) => oidcMode() ? oidcSessionRole(value) : sessionRole(accounts(), value);

export function accessOrigin(request: NextRequest) {
  if (!oidcMode()) return sameOrigin(request);
  const settings = oidcSettings();
  return !!settings && request.headers.get("origin") === settings.origin;
}
