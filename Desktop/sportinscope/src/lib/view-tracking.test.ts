import { afterEach, describe, expect, it, vi } from "vitest";
import { trackArticleView } from "./view-tracking";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setupStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal("window", { sessionStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } });
}

describe("article view cooldown", () => {
  it("suppresses same-article repeats, allowing other articles and later visits", async () => {
    setupStorage();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    await trackArticleView("first");
    await trackArticleView("first");
    await trackArticleView("second");
    clock.mockReturnValue(1_300_000);
    await trackArticleView("first");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("allows retry after failure and still records when storage is unavailable", async () => {
    setupStorage();
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await trackArticleView("first");
    await trackArticleView("first");
    vi.stubGlobal("window", { get sessionStorage() { throw new Error("blocked"); } });
    await trackArticleView("first");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
