import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockArticles } from "@/lib/mock-data/articles";

const db = vi.hoisted(() => ({
  article: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn() },
  player: { findMany: vi.fn() },
  team: { findMany: vi.fn() },
  league: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ isDatabaseConfigured: () => true, getPrisma: () => db }));

import { getArticleIdBySlug, getArticleSitemapEntries, getPublishedArticles } from "./articles";
import { getPlayerOptions, getPlayerSitemapSlugs } from "./players";
import { searchSite } from "./search";

beforeEach(() => vi.resetAllMocks());

describe("reduced data reads", () => {
  it("omits article bodies while preserving AI attribution and view counts", async () => {
    const article = mockArticles[0]!;
    db.article.count.mockResolvedValue(1);
    db.article.findMany.mockResolvedValue([{
      ...article,
      author: { slug: "ai-desk" },
      player: null,
      tags: article.tags.map((tag) => ({ tag })),
      publishedAt: new Date(article.publishedAt!),
      createdAt: new Date(article.createdAt),
      updatedAt: new Date(article.updatedAt),
      _count: { views: 7 },
    }]);
    const result = await getPublishedArticles({ limit: 1 });
    expect(result.items[0]).toMatchObject({ isAiGenerated: true, views: 7 });
    expect(result.items[0]).not.toHaveProperty("content");
    const select = db.article.findMany.mock.calls[0]![0].select;
    expect(select).not.toHaveProperty("content");
    expect(select.author).toEqual({ select: { slug: true } });
  });

  it("uses an id-only view lookup", async () => {
    db.article.findUnique.mockResolvedValue({ id: "article-id" });
    expect(await getArticleIdBySlug("slug")).toBe("article-id");
    expect(db.article.findUnique).toHaveBeenCalledWith({ where: { slug: "slug" }, select: { id: true } });
  });

  it("pages article and player sitemap projections without dropping the next batch", async () => {
    const date = new Date("2026-01-01T00:00:00Z");
    db.article.findMany
      .mockResolvedValueOnce(Array.from({ length: 1000 }, (_, i) => ({ id: `id-${i}`, slug: `slug-${i}`, updatedAt: date })))
      .mockResolvedValueOnce([{ id: "last", slug: "last", updatedAt: date }]);
    db.player.findMany
      .mockResolvedValueOnce(Array.from({ length: 1000 }, (_, i) => ({ slug: `player-${i}` })))
      .mockResolvedValueOnce([{ slug: "last" }]);
    expect(await getArticleSitemapEntries()).toHaveLength(1001);
    expect(db.article.findMany.mock.calls[1]![0]).toMatchObject({
      select: { id: true, slug: true, updatedAt: true }, cursor: { id: "id-999" }, take: 1000, skip: 1,
    });
    expect(await getPlayerSitemapSlugs()).toHaveLength(1001);
    expect(db.player.findMany.mock.calls[1]![0]).toMatchObject({
      select: { slug: true }, cursor: { slug: "player-999" }, take: 1000, skip: 1,
    });
  });

  it("projects CMS options and limits each entity search in the database", async () => {
    db.player.findMany.mockResolvedValue([]);
    await getPlayerOptions();
    expect(db.player.findMany.mock.calls[0]![0].select).toEqual({ id: true, name: true, sport: true, teamId: true });
    db.article.findMany.mockResolvedValue([]);
    db.team.findMany.mockResolvedValue([]);
    db.league.findMany.mockResolvedValue([]);
    await searchSite("arsenal", { articleLimit: 6, entityLimit: 6 });
    for (const model of [db.team, db.player, db.league]) {
      expect(model.findMany.mock.calls.at(-1)![0]).toMatchObject({
        where: { name: { contains: "arsenal", mode: "insensitive" } }, take: 6,
      });
    }
  });
});
