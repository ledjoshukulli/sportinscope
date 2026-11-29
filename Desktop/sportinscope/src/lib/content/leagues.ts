import type { League } from "@/types";
import { isDatabaseConfigured, getPrisma } from "@/lib/db";
import { mockLeagues, getMockLeagueBySlug } from "@/lib/mock-data/leagues";

export async function getAllLeagues(): Promise<League[]> {
  if (isDatabaseConfigured()) return getPrisma().league.findMany({ orderBy: { name: "asc" } });
  return mockLeagues;
}

export async function searchLeaguesByName(query: string, take: number): Promise<League[]> {
  if (isDatabaseConfigured()) {
    return getPrisma().league.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      orderBy: { name: "asc" },
      take,
    });
  }
  return mockLeagues.filter((league) => league.name.toLowerCase().includes(query.toLowerCase())).slice(0, take);
}

export async function getLeagueBySlug(slug: string): Promise<League | null> {
  if (!slug) return null;
  let league: League | null = null;
  if (isDatabaseConfigured()) {
    league = await getPrisma().league.findUnique({ where: { slug } });
  } else {
    league = getMockLeagueBySlug(slug) ?? null;
  }
  if (league) return league;

  // Fallback for lower leagues or un-tracked competitions
  const name = slug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

  return {
    id: `fallback-league-${slug}`,
    name,
    slug,
    sport: "FOOTBALL",
    logoUrl: null,
    country: null,
  };
}
