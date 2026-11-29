import type { SearchResult } from "@/types";
import { searchArticles } from "@/lib/content/articles";
import { searchTeamsByName } from "@/lib/content/teams";
import { searchPlayersByName } from "@/lib/content/players";
import { searchLeaguesByName } from "@/lib/content/leagues";

export async function searchSite(
  query: string,
  limits: { articleLimit: number; entityLimit: number },
): Promise<SearchResult> {
  const q = query.trim();
  if (!q) return { articles: [], teams: [], players: [], leagues: [] };
  const [articles, teams, players, leagues] = await Promise.all([
    searchArticles(q, limits.articleLimit),
    searchTeamsByName(q, limits.entityLimit),
    searchPlayersByName(q, limits.entityLimit),
    searchLeaguesByName(q, limits.entityLimit),
  ]);
  return { articles, teams, players, leagues };
}
