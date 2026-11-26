import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { cache } from "react";

export function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || connectionString.includes("user:password@host")) {
    throw new Error("DATABASE_URL must be configured before creating a database client.");
  }
  const adapter = new PrismaPg({
    connectionString,
    // Workers cannot reuse a TCP connection created by another request.
    maxUses: 1,
  });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const getPrisma = cache(createPrismaClient);
