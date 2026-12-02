import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient, databasePoolConfig, getPrisma } from "./prisma";

afterEach(() => vi.unstubAllEnvs());

describe("Workers-compatible database client", () => {
  it("uses verified TLS with a configured CA without letting sslmode override it", () => {
    const pem = "-----BEGIN CERTIFICATE-----\nexample\n-----END CERTIFICATE-----";
    const config = databasePoolConfig("postgresql://test:test@db.example.com:5432/db?sslmode=require&schema=public", pem);
    expect(config.ssl).toEqual({ ca: pem, rejectUnauthorized: true });
    const url = new URL(config.connectionString);
    expect(url.searchParams.has("sslmode")).toBe(false);
    expect(url.searchParams.get("schema")).toBe("public");
    expect(url.hostname).toBe("db.example.com");
  });

  it("leaves existing configuration unchanged when no CA is configured", () => {
    const url = "postgresql://test:test@db.example.com:5432/db?sslmode=require";
    expect(databasePoolConfig(url, undefined)).toEqual({ connectionString: url, maxUses: 1 });
  });

  it("restores PEM line breaks when a secret field flattens a certificate", () => {
    const config = databasePoolConfig(
      "postgresql://test:test@db.example.com:5432/db?sslmode=require",
      "-----BEGIN CERTIFICATE----- YWJj ZA== -----END CERTIFICATE-----",
    );
    expect(config.ssl).toEqual({
      ca: "-----BEGIN CERTIFICATE-----\nYWJjZA==\n-----END CERTIFICATE-----",
      rejectUnauthorized: true,
    });
  });

  it("rejects malformed certificates and conflicting SSL settings", () => {
    const pem = "-----BEGIN CERTIFICATE-----\nexample\n-----END CERTIFICATE-----";
    expect(() => databasePoolConfig("postgresql://db.example.com/db", "")).toThrow("PEM-encoded");
    expect(() => databasePoolConfig("postgresql://db.example.com/db?sslmode=disable", pem)).toThrow("incompatible sslmode");
    expect(() => databasePoolConfig("postgresql://db.example.com/db?sslrootcert=x", pem)).toThrow("conflict");
    expect(() => databasePoolConfig("postgresql://db.example.com/db?sslnegotiation=direct", pem)).toThrow("conflict");
  });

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
