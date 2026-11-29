import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const author = vi.hoisted(() => ({ upsert: vi.fn(), findUnique: vi.fn() }));
vi.mock("@/lib/db", () => ({ isDatabaseConfigured: () => true, getPrisma: () => ({ author }) }));
import { getSportInScopeAuthor } from "./taxonomy";

beforeEach(() => vi.resetAllMocks());

describe("shared author", () => {
  it("preserves existing profile fields", async () => {
    author.upsert.mockResolvedValue({ id: "author", name: "Existing profile" });
    expect(await getSportInScopeAuthor()).toMatchObject({ name: "Existing profile" });
    expect(author.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: {} }));
  });

  it("recovers a concurrent creation but surfaces other unique conflicts", async () => {
    const error = new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2002", clientVersion: "test" });
    author.upsert.mockRejectedValue(error);
    author.findUnique.mockResolvedValueOnce({ id: "concurrent" }).mockResolvedValueOnce(null);
    expect(await getSportInScopeAuthor()).toMatchObject({ id: "concurrent" });
    await expect(getSportInScopeAuthor()).rejects.toBe(error);
  });
});
