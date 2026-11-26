import { afterEach, describe, expect, it, vi } from "vitest";
import { FootballDataProvider } from "./football-data-provider";
import { NBADataProvider } from "./nba-data-provider";
import { MockSportsProvider } from "./mock-provider";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("production sports data integrity", () => {
  it("prevents demo scores in production while retaining local demo mode", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => new MockSportsProvider("FOOTBALL")).toThrow("disabled in production");
    vi.stubEnv("NODE_ENV", "development");
    expect(await new MockSportsProvider("FOOTBALL").getRecentMatches()).not.toHaveLength(0);
  });

  it("does not turn failed live requests into invented results", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 429 })));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(new FootballDataProvider().getRecentMatches()).rejects.toThrow("football-data.org request failed: 429");
    await expect(new NBADataProvider().getRecentMatches()).rejects.toThrow("disabled in production");
    expect(warning).toHaveBeenCalled();
  });

  it("preserves football authentication errors and network failures in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetch);
    await expect(new FootballDataProvider().getUpcomingMatches()).rejects.toThrow(
      "football-data.org request failed: 401",
    );
    const failure = new Error("Network unavailable");
    fetch.mockRejectedValue(failure);
    await expect(new FootballDataProvider().getLiveMatches()).rejects.toBe(failure);
  });

  it("retains football demo fallback after a failed development request", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network unavailable")));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await new FootballDataProvider().getUpcomingMatches()).not.toHaveLength(0);
    expect(warning).toHaveBeenCalled();
  });

  it("reports the rejected football request and provider details without exposing the API key", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FOOTBALL_API_KEY", "test-private-token");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response('{"message":"Invalid date range for test-private-token"}', { status: 400 }),
      ),
    );
    const result = new FootballDataProvider().getUpcomingMatches();
    await expect(result).rejects.toThrow("/matches?dateFrom=");
    await expect(result).rejects.toThrow("Invalid date range for [REDACTED]");
    await expect(result).rejects.not.toThrow("test-private-token");
  });

  it("bounds football provider response details in errors", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x".repeat(2000), { status: 400 })));
    const result = new FootballDataProvider().getLiveMatches();
    await expect(result).rejects.toThrow(
      `(/matches?status=LIVE): ${"x".repeat(500)}`,
    );
    await expect(result).rejects.not.toThrow("x".repeat(501));
  });

  it("reports a failed NBA standings feed instead of displaying a demo ranking", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
    await expect(new NBADataProvider().getStandings("nba")).rejects.toThrow("ESPN NBA standings request failed: 503");
  });

  it("still allows a successful live provider to run in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ matches: [] })));
    expect(await new FootballDataProvider().getLiveMatches()).toEqual([]);
  });
});
