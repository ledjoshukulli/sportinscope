/**
 * Whether a real database connection is configured. In local development,
 * the content layer serves bundled mock data when no database is configured.
 * Cloudflare Workers require a Hyperdrive binding.
 *
 * This check intentionally also treats the literal placeholder value from
 * .env.example as "not configured" so a copy/paste without editing it
 * doesn't attempt (and fail) a real connection.
 */
import { getDatabaseTarget, getPrisma } from "./prisma";

export function isDatabaseConfigured(): boolean {
  const url = getDatabaseTarget().connectionString;
  if (!url || url.includes("user:password@host")) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL must be configured in production; refusing to serve bundled mock content.");
    }
    return false;
  }
  return true;
}

export { getPrisma };

/**
 * Retries once after reconnecting on "server closed the connection" (P1017).
 * Long-running jobs (e.g. the live-data sync) can sit idle for a while
 * waiting on rate-limited external APIs between DB calls, which is long
 * enough for a pooled Postgres connection (e.g. Supabase's pgbouncer) to get
 * dropped server-side — without this, the whole job crashes outright.
 */
export async function withDbReconnectRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? (error as { code?: string }).code : undefined;
    if (code !== "P1017") throw error;
    await getPrisma().$connect();
    return fn();
  }
}
