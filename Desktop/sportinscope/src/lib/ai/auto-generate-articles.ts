import { endOfISOWeek, getISOWeek, getISOWeekYear, startOfISOWeek } from "date-fns";
import { getPrisma, withDbReconnectRetry } from "@/lib/db";
import { estimateReadingTime, slugify } from "@/lib/utils";
import { generateMatchOfTheRound, generateStandingsRecap, generateTransferArticle, generateViralNewsArticle } from "@/lib/ai/article-generator";
import { getViralSportsHeadlines } from "@/lib/ai/news-provider";
import { findArticleImage } from "@/lib/ai/image-finder";
import { getSportsProvider } from "@/lib/api";
import { appendReportingNotes, buildMatchContext, getStandingsSnapshot, hasReportedScore } from "./reporting-context";
import type { Sport } from "@/types";

/** Fixtures aren't tagged with a round/matchday, so an ISO week is used as the round proxy. */
function getRoundWindow(date: Date): { start: Date; end: Date; key: string } {
  return { start: startOfISOWeek(date), end: endOfISOWeek(date), key: `${getISOWeekYear(date)}-w${getISOWeek(date)}` };
}

const UNRANKED_POSITION = 9999;

/** Combined table position of both sides — lower means a bigger top-of-table clash. */
function matchImportance(match: { homeTeamId: string; awayTeamId: string }, positionByTeamId: Map<string, number>): number {
  return (positionByTeamId.get(match.homeTeamId) ?? UNRANKED_POSITION) + (positionByTeamId.get(match.awayTeamId) ?? UNRANKED_POSITION);
}

// Stock fallback photos (same source used by the mock-data seed) so every
// AI-generated draft has a featured image an editor can swap out later.
const STOCK_IMAGES: Record<"FOOTBALL" | "NBA" | "OTHER", string[]> = {
  FOOTBALL: [
    "https://images.unsplash.com/photo-1508098682722-e99c43a406b2?q=80&w=1600&auto=format&fit=crop",
    "https://images.unsplash.com/photo-1522778119026-d647f0596c20?q=80&w=1600&auto=format&fit=crop",
    "https://images.unsplash.com/photo-1550745165-9bc0b252726f?q=80&w=1600&auto=format&fit=crop",
    "https://images.unsplash.com/photo-1579952363873-27f3bade9f55?q=80&w=1600&auto=format&fit=crop",
  ],
  NBA: [
    "https://images.unsplash.com/photo-1519861531473-9200262188bf?q=80&w=1600&auto=format&fit=crop",
    "https://images.unsplash.com/photo-1518091043644-c1d4457512c6?q=80&w=1600&auto=format&fit=crop",
    "https://images.unsplash.com/photo-1546519638-68e109498ffc?q=80&w=1600&auto=format&fit=crop",
    "https://images.unsplash.com/photo-1574629810360-7efbbe195018?q=80&w=1600&auto=format&fit=crop",
  ],
  OTHER: ["https://images.unsplash.com/photo-1461896836934-ffe607ba8211?q=80&w=1600&auto=format&fit=crop"],
};

function pickFeaturedImage(sport: Sport, seed: string): string {
  const pool = STOCK_IMAGES[sport === "NBA" ? "NBA" : sport === "FOOTBALL" ? "FOOTBALL" : "OTHER"];
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return pool[hash % pool.length]!;
}

/** Get-or-create tags by name (matched on slug) and return their ids. */
async function resolveTagIds(names: (string | null | undefined)[]): Promise<string[]> {
  const ids: string[] = [];
  for (const raw of names) {
    const name = raw?.trim();
    if (!name) continue;
    const slug = slugify(name);
    if (!slug) continue;
    const tag = await getPrisma().tag.upsert({ where: { slug }, update: {}, create: { name, slug } });
    if (!ids.includes(tag.id)) ids.push(tag.id);
  }
  return ids;
}

export interface AutoGenerateArticlesInput {
  /** DB ids of matches upserted as FINISHED during the triggering sync run. */
  finishedMatchIds: string[];
  /** DB ids of leagues whose standings were upserted during the triggering sync run. */
  leagueIds: string[];
  /** Limits a scheduled run to match articles so it stays within serverless time limits. */
  mode?: "all" | "matches";
}

export interface AutoGenerateArticlesResult {
  articlesGenerated: number;
  skipped: number;
  errors: string[];
}

const AI_AUTHOR_SLUG = "ai-desk";

async function getOrCreateAiAuthor() {
  return getPrisma().author.upsert({
    where: { slug: AI_AUTHOR_SLUG },
    update: {
      bio: "Automated articles generated from sports data and attributed reports. Published automatically without human pre-publication review.",
    },
    create: {
      name: "SportInScope",
      slug: AI_AUTHOR_SLUG,
      bio: "Automated articles generated from sports data and attributed reports. Published automatically without human pre-publication review.",
      title: "Automated Reporting",
    },
  });
}

async function getCategoryIdBySlug(slug: string): Promise<string | null> {
  const category = await getPrisma().category.findUnique({ where: { slug } });
  return category?.id ?? null;
}

async function articleSlugExists(slug: string): Promise<boolean> {
  const existing = await getPrisma().article.findUnique({ where: { slug }, select: { id: true } });
  return Boolean(existing);
}

/**
 * Generates articles from live data: recap articles for finished matches
 * (across Football, Champions League, NBA, etc.), standings recaps, confirmed
 * transfers, and viral news are published immediately for timely views. Safe
 * to call repeatedly: every article has a deterministic slug, so re-runs
 * skip anything already generated instead of duplicating it.
 */
export async function autoGenerateArticles(input: AutoGenerateArticlesInput): Promise<AutoGenerateArticlesResult> {
  const result: AutoGenerateArticlesResult = { articlesGenerated: 0, skipped: 0, errors: [] };
  if (!process.env.AI_API_KEY) return result;

  const startTime = Date.now();
  const MAX_EXECUTION_TIME_MS = 15000;
  const MAX_ARTICLES_PER_RUN = 2;

  function isBudgetExceeded(): boolean {
    return result.articlesGenerated >= MAX_ARTICLES_PER_RUN || Date.now() - startTime > MAX_EXECUTION_TIME_MS;
  }

  const author = await getOrCreateAiAuthor();

  // --- Match recaps: generate an article for every finished match ---
  if (input.finishedMatchIds.length > 0) {
    const finishedMatches = await getPrisma().match.findMany({
      where: { id: { in: input.finishedMatchIds }, status: "FINISHED" },
      include: { homeTeam: true, awayTeam: true, league: true },
      orderBy: { startTime: "desc" },
    });

    for (const finished of finishedMatches) {
      if (isBudgetExceeded()) {
        break;
      }

      const league = finished.league;
      const homeSlug = slugify(finished.homeTeam.name);
      const awaySlug = slugify(finished.awayTeam.name);
      const matchIdHash = finished.id.slice(0, 8);
      const slug = `${homeSlug}-vs-${awaySlug}-recap-${matchIdHash}`;

      try {
        if (await articleSlugExists(slug)) {
          result.skipped++;
          continue;
        }

        if (!hasReportedScore(finished)) {
          throw new Error("Refusing to publish a match without a live-provider record and complete final score.");
        }
        const history = await getPrisma().match.findMany({
          where: {
            leagueId: league.id,
            status: "FINISHED",
            startTime: { lt: finished.startTime, gte: new Date(finished.startTime.getTime() - 30 * 86_400_000) },
            OR: [
              { homeTeamId: { in: [finished.homeTeamId, finished.awayTeamId] } },
              { awayTeamId: { in: [finished.homeTeamId, finished.awayTeamId] } },
            ],
          },
          include: { homeTeam: true, awayTeam: true },
          orderBy: { startTime: "desc" },
        });
        const context = buildMatchContext(finished, history);

        let categorySlug = league.sport === "NBA" ? "nba-news" : "football-news";
        if (league.slug.includes("champions-league") || league.name.toLowerCase().includes("champions league")) {
          categorySlug = "champions-league-news";
        }
        let categoryId = await getCategoryIdBySlug(categorySlug);
        if (!categoryId && categorySlug === "champions-league-news") {
          categoryId = await getCategoryIdBySlug("football-news");
        }
        if (!categoryId) {
          result.errors.push(`Match recap ${finished.id}: missing category "${categorySlug}"`);
          continue;
        }

        const generated = await generateMatchOfTheRound({
          leagueName: league.name,
          homeTeamName: finished.homeTeam.name,
          awayTeamName: finished.awayTeam.name,
          homeScore: finished.homeScore,
          awayScore: finished.awayScore,
          homePosition: null,
          awayPosition: null,
          context,
        });
        const content = appendReportingNotes(generated.content, context);

        const tagIds = await resolveTagIds([league.name, finished.homeTeam.name, finished.awayTeam.name, ...generated.tags]);
        const featuredImage = await findArticleImage({
          query: `${finished.homeTeam.name} ${finished.awayTeam.name} ${league.name}`,
          sport: league.sport,
          seed: slug,
          leagueSlug: league.slug,
        });

        await withDbReconnectRetry(() =>
          getPrisma().article.create({
            data: {
              title: generated.title,
              slug,
              excerpt: generated.excerpt.slice(0, 320),
              content,
              featuredImage,
              seoTitle: generated.seoTitle.slice(0, 70),
              metaDescription: generated.metaDescription.slice(0, 160),
              status: "PUBLISHED",
              publishedAt: new Date(),
              readingTimeMins: estimateReadingTime(content),
              authorId: author.id,
              categoryId,
              sport: league.sport,
              leagueId: league.id,
              teamId: finished.homeTeamId,
              tags: { create: tagIds.map((tagId) => ({ tagId })) },
            },
          }),
        );
        result.articlesGenerated++;
      } catch (error) {
        result.errors.push(`Match recap ${finished.id}: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
  }

  if (input.mode === "matches") return result;

  // --- Standings recaps --------------------------------------------------
  if (input.leagueIds.length > 0 && !isBudgetExceeded()) {
    const leagues = await getPrisma().league.findMany({ where: { id: { in: input.leagueIds } } });
    for (const league of leagues) {
      if (isBudgetExceeded()) break;
      try {
        if (league.sport !== "FOOTBALL" || !process.env.FOOTBALL_API_KEY) {
          throw new Error("No supported live standings source configured; demo tables will not become articles.");
        }
        const snapshot = getStandingsSnapshot(await getSportsProvider("FOOTBALL").getStandings(league.slug));
        const slug = `standings-update-${league.slug}-${slugify(snapshot.season)}-${snapshot.key}`;
        if (await articleSlugExists(slug)) {
          result.skipped++;
          continue;
        }
        const categoryId = await getCategoryIdBySlug("analysis");
        if (!categoryId) {
          result.errors.push(`Standings ${league.slug}: missing category "analysis"`);
          continue;
        }
        const generated = await generateStandingsRecap({
          leagueName: league.name,
          rows: snapshot.rows.map((s) => ({
            position: s.position,
            teamName: s.team.name,
            points: s.points,
            played: s.played,
            won: s.won,
            drawn: s.drawn,
            lost: s.lost,
          })),
          context: snapshot.context,
        });
        const content = appendReportingNotes(generated.content, snapshot.context);
        const tagIds = await resolveTagIds([league.name, "standings", ...generated.tags]);
        const featuredImage = await findArticleImage({
          query: `${league.name} football table standings stadium`,
          sport: league.sport,
          seed: slug,
          leagueSlug: league.slug,
        });

        await withDbReconnectRetry(() =>
          getPrisma().article.create({
            data: {
              title: generated.title,
              slug,
              excerpt: generated.excerpt.slice(0, 320),
              content,
              featuredImage,
              seoTitle: generated.seoTitle.slice(0, 70),
              metaDescription: generated.metaDescription.slice(0, 160),
              status: "PUBLISHED",
              publishedAt: new Date(),
              readingTimeMins: estimateReadingTime(content),
              authorId: author.id,
              categoryId,
              sport: league.sport,
              leagueId: league.id,
              tags: { create: tagIds.map((tagId) => ({ tagId })) },
            },
          }),
        );
        result.articlesGenerated++;
      } catch (error) {
        result.errors.push(`Standings ${league.slug}: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
  }

  // --- Confirmed transfers -------------------------------------------------
  if (!isBudgetExceeded()) {
    const confirmedTransfers = await getPrisma().transfer.findMany({
      where: { status: "CONFIRMED" },
      include: { fromTeam: true, toTeam: true },
    });

    for (const transfer of confirmedTransfers) {
      if (isBudgetExceeded()) break;
      const slug = `transfer-update-${transfer.id}`;
    try {
      if (await articleSlugExists(slug)) {
        result.skipped++;
        continue;
      }
      const categoryId = await getCategoryIdBySlug("transfers");
      if (!categoryId) {
        result.errors.push(`Transfer ${transfer.id}: missing category "transfers"`);
        continue;
      }
      const generated = await generateTransferArticle({
        playerName: transfer.playerName,
        fromTeamName: transfer.fromTeam?.name ?? null,
        toTeamName: transfer.toTeam?.name ?? null,
        status: transfer.status,
        feeAmount: transfer.feeAmount,
        source: transfer.source,
        sourceUrl: transfer.sourceUrl,
      });
      const content = appendReportingNotes(generated.content,
        `Reported source: ${transfer.source}${transfer.sourceUrl ? ` (${transfer.sourceUrl})` : ". No source URL was supplied."}\n\nDeal status in our record: ${transfer.status}. Reported fee: ${transfer.feeAmount ?? "undisclosed"}.`);
      const leagueId = transfer.toTeam?.leagueId ?? transfer.fromTeam?.leagueId ?? null;
      const tagIds = await resolveTagIds([transfer.playerName, transfer.fromTeam?.name, transfer.toTeam?.name, ...generated.tags]);
      const featuredImage = await findArticleImage({
        query: `${transfer.playerName} ${transfer.toTeam?.name ?? transfer.fromTeam?.name ?? "transfer football"}`,
        sport: transfer.sport,
        seed: slug,
        leagueSlug: "transfers",
      });

      await withDbReconnectRetry(() =>
        getPrisma().article.create({
          data: {
            title: generated.title,
            slug,
            excerpt: generated.excerpt.slice(0, 320),
            content,
            featuredImage,
            seoTitle: generated.seoTitle.slice(0, 70),
            metaDescription: generated.metaDescription.slice(0, 160),
            status: "PUBLISHED",
            publishedAt: new Date(),
            readingTimeMins: estimateReadingTime(content),
            authorId: author.id,
            categoryId,
            sport: transfer.sport,
            leagueId,
            teamId: transfer.toTeamId ?? transfer.fromTeamId ?? null,
            playerId: transfer.playerId ?? null,
            tags: { create: tagIds.map((tagId) => ({ tagId })) },
          },
        }),
      );
      result.articlesGenerated++;
    } catch (error) {
      result.errors.push(`Transfer ${transfer.id}: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
}

  // --- Viral news --------------------------------------------------------
  if (!isBudgetExceeded()) {
    try {
      const headlines = await getViralSportsHeadlines(5);
      for (const headline of headlines) {
        if (isBudgetExceeded()) break;
        const slug = `viral-${slugify(headline.title).slice(0, 80)}`;
        try {
          if (await articleSlugExists(slug)) {
            result.skipped++;
            continue;
          }
          const isNba = /nba|basketball/i.test(headline.title);
          const categorySlug = isNba ? "nba-news" : "football-news";
          const categoryId = await getCategoryIdBySlug(categorySlug);
          if (!categoryId) {
            result.errors.push(`Viral news: missing category "${categorySlug}"`);
            continue;
          }
          const generated = await generateViralNewsArticle({
            headline: headline.title,
            description: headline.description,
            sourceName: headline.sourceName,
            sourceUrl: headline.url,
          });
          const content = appendReportingNotes(generated.content,
            `Underlying report: ${headline.sourceName} (${headline.url}). Source publication time: ${headline.publishedAt}.\n\nThis is based on the source headline and summary, not independent reporting or verification of the full source article.`);
          const sport: Sport = isNba ? "NBA" : "FOOTBALL";
          const tagIds = await resolveTagIds(["trending", ...generated.tags]);
          const featuredImage = await findArticleImage({
            query: headline.title,
            sport,
            seed: slug,
            leagueSlug: isNba ? "nba" : "football",
          });

          await withDbReconnectRetry(() =>
            getPrisma().article.create({
              data: {
                title: generated.title,
                slug,
                excerpt: generated.excerpt.slice(0, 320),
                content,
                featuredImage,
                seoTitle: generated.seoTitle.slice(0, 70),
                metaDescription: generated.metaDescription.slice(0, 160),
                status: "PUBLISHED",
                publishedAt: new Date(),
                readingTimeMins: estimateReadingTime(content),
                authorId: author.id,
                categoryId,
                sport,
                tags: { create: tagIds.map((tagId) => ({ tagId })) },
              },
            }),
          );
          result.articlesGenerated++;
        } catch (error) {
          result.errors.push(`Viral news "${headline.title}": ${error instanceof Error ? error.message : "unknown error"}`);
        }
      }
    } catch (error) {
      result.errors.push(`Viral news fetch failed: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }

  return result;
}

