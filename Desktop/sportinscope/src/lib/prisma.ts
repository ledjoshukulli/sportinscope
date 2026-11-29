import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { cache } from "react";
import { measurePrismaOperation, prismaDiagnosticsEnabled } from "@/lib/prisma-diagnostics";

export function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || connectionString.includes("user:password@host")) {
    throw new Error("DATABASE_URL must be configured before creating a database client.");
  }
  const adapter = new PrismaPg({
    connectionString,
    // Workers cannot reuse a TCP connection created by another request.
    maxUses: 1,
  });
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
