import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { autoGenerateArticles } from "@/lib/ai/auto-generate-articles";
import { getPrisma } from "@/lib/db";
import type { Sport } from "@/types";

export const maxDuration = 60;

const SPORT_VALUES: Sport[] = ["FOOTBALL", "NBA", "NFL", "MLB", "F1", "TENNIS", "NHL"];

function parseSports(params: URLSearchParams): Sport[] | undefined {
  const raw = params.get("sports");
  if (!raw) return undefined;
  const sports = raw
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter((value): value is Sport => SPORT_VALUES.includes(value as Sport));
  return sports.length > 0 ? sports : undefined;
}

async function isAuthorized(request: NextRequest): Promise<boolean> {
  const secret = process.env.SYNC_SECRET;
  const authHeader = request.headers.get("authorization");

  if (secret && authHeader === `Bearer ${secret}`) return true;

  try {
    await requireAdmin();
    return true;
  } catch {
    return false;
  }
}

/** POST /api/admin/generate-articles — generate articles from recent live data. */
export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sports = parseSports(request.nextUrl.searchParams);
  const hoursParam = Number(request.nextUrl.searchParams.get("hours"));
  const lookbackHours = !isNaN(hoursParam) && hoursParam > 0 ? hoursParam : 72;
  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);

  try {
    const matches = await getPrisma().match.findMany({
      where: {
        status: "FINISHED",
        startTime: { gte: since },
        ...(sports ? { league: { sport: { in: sports } } } : {}),
      },
      select: { id: true },
    });
    const leagues = await getPrisma().league.findMany({
      where: sports ? { sport: { in: sports } } : undefined,
      select: { id: true },
    });

    const result = await autoGenerateArticles({
      finishedMatchIds: matches.map((match) => match.id),
      leagueIds: leagues.map((league) => league.id),
      mode: "all",
    });

    return NextResponse.json({
      ok: true,
      result,
      matchesConsidered: matches.length,
      leaguesConsidered: leagues.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown article generation error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
