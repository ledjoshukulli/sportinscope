import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient, getPrisma } from "./prisma";

afterEach(() => vi.unstubAllEnvs());

describe("Workers-compatible database client", () => {
  it("reports missing configuration when a client is requested, not when the module loads", () => {
    vi.stubEnv("DATABASE_URL", "");
    expect(() => getPrisma()).toThrow("DATABASE_URL must be configured");
    vi.stubEnv("DATABASE_URL", "postgresql://user:password@host:5432/sportinscope");
    expect(() => getPrisma()).toThrow("DATABASE_URL must be configured");
  });

  it("initializes the JavaScript engine with the PostgreSQL adapter without a native engine or database connection", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:1/test");
    const client = createPrismaClient();
    try {
      await expect(client.$connect()).resolves.toBeUndefined();
    } finally {
      await client.$disconnect();
    }
  });

  it("does not share clients outside a React render request", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:1/test");
    const first = getPrisma();
    const second = getPrisma();
    try {
      expect(second).not.toBe(first);
      await expect(Promise.all([first.$connect(), second.$connect()])).resolves.toEqual([undefined, undefined]);
    } finally {
      await Promise.all([first.$disconnect(), second.$disconnect()]);
    }
  });
});
