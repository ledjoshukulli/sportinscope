import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cache } from "react";
import { measurePrismaOperation, prismaDiagnosticsEnabled } from "@/lib/prisma-diagnostics";

declare global {
  interface CloudflareEnv {
    HYPERDRIVE?: { connectionString: string };
  }
}

export function getDatabaseTarget() {
  if (typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers") {
    const binding = getCloudflareContext().env.HYPERDRIVE;
    if (!binding?.connectionString) {
      throw new Error("HYPERDRIVE binding must be configured for Cloudflare Workers.");
    }
    return { connectionString: binding.connectionString, caCertificate: undefined };
  }

  return { connectionString: process.env.DATABASE_URL, caCertificate: process.env.DATABASE_CA_CERT };
}

export function databasePoolConfig(connectionString: string, caCertificate: string | undefined) {
  if (caCertificate === undefined) return { connectionString, maxUses: 1 };

  let ca = caCertificate.trim();
  if (!ca.includes("\n") && !ca.includes("\r")) {
    const flattened = ca.match(/^-----BEGIN CERTIFICATE-----([\s\S]+)-----END CERTIFICATE-----$/);
    if (flattened && flattened[1] !== undefined) {
      const body = flattened[1].replace(/\s/g, "");
      if (/^[A-Za-z0-9+/]+={0,2}$/.test(body)) {
        ca = `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;
      }
    }
  }
  if (!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(ca)) {
    throw new Error("DATABASE_CA_CERT must contain a PEM-encoded CA certificate.");
  }

  const url = new URL(connectionString);
  const sslModes = url.searchParams.getAll("sslmode");
  if (sslModes.length > 1 || sslModes.some((mode) => !["require", "verify-ca", "verify-full"].includes(mode))) {
    throw new Error("DATABASE_URL has an incompatible sslmode for DATABASE_CA_CERT.");
  }
  if (["ssl", "sslcert", "sslkey", "sslrootcert"].some((key) => url.searchParams.has(key)) ||
      url.searchParams.getAll("sslnegotiation").includes("direct")) {
    throw new Error("DATABASE_URL has SSL parameters that conflict with DATABASE_CA_CERT.");
  }

  // node-postgres replaces the ssl object if the connection string contains sslmode.
  url.searchParams.delete("sslmode");
  return {
    connectionString: url.toString(),
    maxUses: 1,
    ssl: { ca, rejectUnauthorized: true },
  };
}

export function createPrismaClient() {
  const { connectionString, caCertificate } = getDatabaseTarget();
  if (!connectionString || connectionString.includes("user:password@host")) {
    throw new Error("DATABASE_URL must be configured before creating a database client.");
  }
  const adapter = new PrismaPg(databasePoolConfig(connectionString, caCertificate));
  const diagnostics = prismaDiagnosticsEnabled();
  const client = new PrismaClient({
    adapter,
    log: diagnostics
      ? [{ emit: "event", level: "query" }, "error", "warn"]
      : process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
  if (diagnostics) {
    client.$on("query", (event) => {
      console.info("[prisma-sql]", { durationMs: event.duration });
    });
  }
  return client.$extends({
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (!prismaDiagnosticsEnabled()) return query(args);
        return measurePrismaOperation(model, operation, () => query(args));
      },
    },
  });
}

export const getPrisma = cache(createPrismaClient);
