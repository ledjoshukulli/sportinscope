import type { Player } from "@/types";
import { isDatabaseConfigured, getPrisma } from "@/lib/db";
import { mockPlayers, getMockPlayerBySlug, getMockPlayersByTeam } from "@/lib/mock-data/players";

/** Prisma stores dateOfBirth as a native Date; our domain type expects an ISO string. */
function toPlayer<T extends { dateOfBirth: Date | null }>(
  row: T,
): Omit<T, "dateOfBirth"> & Pick<Player, "dateOfBirth"> {
  return { ...row, dateOfBirth: row.dateOfBirth ? row.dateOfBirth.toISOString() : null };
}

export type PlayerOption = Pick<Player, "id" | "name" | "sport" | "teamId">;

export async function getPlayerOptions(): Promise<PlayerOption[]> {
  if (isDatabaseConfigured()) {
    return getPrisma().player.findMany({
      select: { id: true, name: true, sport: true, teamId: true },
      orderBy: { name: "asc" },
    });
  }
  return mockPlayers.map(({ id, name, sport, teamId }) => ({ id, name, sport, teamId }));
}

export async function getPlayerSitemapSlugs(): Promise<string[]> {
  if (!isDatabaseConfigured()) return mockPlayers.map((player) => player.slug);
  const slugs: string[] = [];
  let cursor: string | undefined;
  const batchSize = 1000;
  while (true) {
    const rows = await getPrisma().player.findMany({
      select: { slug: true },
      orderBy: { slug: "asc" },
      take: batchSize,
      ...(cursor ? { cursor: { slug: cursor }, skip: 1 } : {}),
    });
    slugs.push(...rows.map((row) => row.slug));
    if (rows.length < batchSize) return slugs;
    cursor = rows[rows.length - 1]!.slug;
  }
}

export async function searchPlayersByName(query: string, take: number): Promise<Player[]> {
  if (isDatabaseConfigured()) {
    const rows = await getPrisma().player.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { team: true },
      orderBy: { name: "asc" },
      take,
    });
    return rows.map(toPlayer);
  }
  return mockPlayers.filter((player) => player.name.toLowerCase().includes(query.toLowerCase())).slice(0, take);
}

export async function getPlayerBySlug(slug: string): Promise<Player | null> {
  if (isDatabaseConfigured()) {
    const row = await getPrisma().player.findUnique({ where: { slug }, include: { team: true } });
    return row ? toPlayer(row) : null;
  }
  return getMockPlayerBySlug(slug) ?? null;
}

export async function getPlayersByTeamId(teamId: string): Promise<Player[]> {
  if (isDatabaseConfigured()) {
    const rows = await getPrisma().player.findMany({ where: { teamId }, include: { team: true } });
    return rows.map(toPlayer);
  }
  return getMockPlayersByTeam(teamId);
}
