import { NextResponse, type NextRequest } from "next/server";
import { searchSite } from "@/lib/content/search";
import { searchQuerySchema } from "@/lib/validations";
import type { SearchResult } from "@/types";
import { withPrismaDiagnostics } from "@/lib/prisma-diagnostics";

export const dynamic = "force-dynamic";

/** GET /api/search?q=... — cross-entity search used by the header search overlay and /search page. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const parsed = searchQuerySchema.safeParse({ q });
  if (!parsed.success) {
    return NextResponse.json<SearchResult>({ articles: [], teams: [], players: [], leagues: [] });
  }

  const result = await withPrismaDiagnostics("api/search", () =>
    searchSite(parsed.data.q.toLowerCase(), { articleLimit: 6, entityLimit: 6 }),
  );

  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
