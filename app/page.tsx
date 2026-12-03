import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { accounts, SESSION_COOKIE, sessionRole } from "@/lib/dashboard-auth";
import Dashboard from "@/components/dashboard";
import { backendFetch } from "@/lib/server-api";
import type { Overview } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const config = accounts();
  if (config.length || process.env.NODE_ENV !== "development") {
    const role = await sessionRole(config, (await cookies()).get(SESSION_COOKIE)?.value);
    if (!role) redirect("/login");
    if (role !== "admin") redirect("/operacao");
  }
  let overview: Overview | null = null;
  let connectionError: string | null = null;
  try {
    const response = await backendFetch("/api/overview");
    if (!response.ok) throw new Error("Backend respondeu HTTP " + response.status);
    overview = await response.json() as Overview;
  } catch (error) {
    connectionError = error instanceof Error ? error.message : "Backend indisponível";
  }
  return <Dashboard initialData={overview} connectionError={connectionError}/>;
}
