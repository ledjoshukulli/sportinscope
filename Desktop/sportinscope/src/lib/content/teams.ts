import type { Sport, Team } from "@/types";
import { isDatabaseConfigured, getPrisma } from "@/lib/db";
import { mockTeams, getMockTeamBySlug, getMockTeamsBySport } from "@/lib/mock-data/teams";

export async function getAllTeams(): Promise<Team[]> {
  if (isDatabaseConfigured()) return getPrisma().team.findMany({ include: { league: true }, orderBy: { name: "asc" } });
  return mockTeams;
}

export async function searchTeamsByName(query: string, take: number): Promise<Team[]> {
  if (isDatabaseConfigured()) {
    return getPrisma().team.findMany({
      where: { name: { contains: query, mode: "insensitive" } },
      include: { league: true },
      orderBy: { name: "asc" },
      take,
    });
  }
  return mockTeams.filter((team) => team.name.toLowerCase().includes(query.toLowerCase())).slice(0, take);
}

export async function getTeamsBySport(sport: Sport): Promise<Team[]> {
  if (isDatabaseConfigured())
    return getPrisma().team.findMany({ where: { sport }, include: { league: true }, orderBy: { name: "asc" } });
  return getMockTeamsBySport(sport);
}

export async function getTeamBySlug(slug: string): Promise<Team | null> {
  if (!slug) return null;
  let team: Team | null = null;
  if (isDatabaseConfigured()) {
    team = await getPrisma().team.findUnique({ where: { slug }, include: { league: true } });
  } else {
    team = getMockTeamBySlug(slug) ?? null;
  }
  if (team) return team;

  // Fallback for teams from lower leagues or live providers not in DB/mock
  const name = slug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

  return {
    id: `fallback-team-${slug}`,
    name,
    slug,
    shortName: name.length > 3 ? name.slice(0, 3).toUpperCase() : name.toUpperCase(),
    sport: "FOOTBALL",
    leagueId: null,
    league: null,
    logoUrl: null,
    city: null,
    foundedYear: null,
    colorPrimary: null,
    colorSecondary: null,
  };
}
