import { afterEach, describe, expect, it, vi } from "vitest";
import { measurePrismaOperation, withPrismaDiagnostics } from "./prisma-diagnostics";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("Prisma diagnostics", () => {
  it("keeps overlapping scopes separate without logging query values", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("PRISMA_QUERY_DIAGNOSTICS", "1");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    await Promise.all([
      withPrismaDiagnostics("one", async () => {
        await Promise.all([
          measurePrismaOperation("Article", "findMany", async () => "sensitive-value"),
          measurePrismaOperation("Article", "count", async () => 1),
        ]);
      }),
      withPrismaDiagnostics("two", () => measurePrismaOperation("Player", "findMany", async () => 1)),
    ]);
    const summaries = log.mock.calls.filter(([name]) => name === "[prisma-scope]").map(([, data]) => data);
    expect(summaries).toEqual(expect.arrayContaining([
      expect.objectContaining({ scope: "one", operations: 2 }),
      expect.objectContaining({ scope: "two", operations: 1 }),
    ]));
    expect(JSON.stringify(log.mock.calls)).not.toContain("sensitive-value");
  });

  it("does not produce scope logs in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PRISMA_QUERY_DIAGNOSTICS", "1");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await withPrismaDiagnostics("scope", async () => 42)).toBe(42);
    expect(log).not.toHaveBeenCalled();
  });
});
