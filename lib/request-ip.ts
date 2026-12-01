import { headers } from "next/headers";
import { getServerEnv } from "@/lib/env";

/**
 * Client IP for audit logs and login throttling. Forwarding headers can be
 * forged by any client, so they are only honoured when TRUST_PROXY is enabled
 * (i.e. the app runs behind a reverse proxy that sets them).
 */
export async function clientIp(): Promise<string | undefined> {
  if (!getServerEnv().TRUST_PROXY) return undefined;
  const headerList = await headers();
  return (
    headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headerList.get("x-real-ip") ||
    undefined
  );
}
