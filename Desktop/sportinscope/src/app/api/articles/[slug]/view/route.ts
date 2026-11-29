import { NextResponse, type NextRequest } from "next/server";
import { getArticleIdBySlug, recordArticleView } from "@/lib/content/articles";
import { hashSessionSignal } from "@/lib/utils";
import { withPrismaDiagnostics } from "@/lib/prisma-diagnostics";

/**
 * POST /api/articles/[slug]/view — records a privacy-conscious view signal
 * used to power the trending algorithm. No IP address or other PII is ever
 * stored: the "session hash" is derived from the user-agent and a daily
 * bucket. It is not a unique visitor identifier and is not used to deduplicate.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return withPrismaDiagnostics("api/article-view", async () => {
    const articleId = await getArticleIdBySlug(slug);
    if (!articleId) {
      return NextResponse.json({ error: "Article not found" }, { status: 404 });
    }

    const userAgent = request.headers.get("user-agent") ?? "unknown";
    const dayBucket = new Date().toISOString().slice(0, 10);
    const sessionHash = hashSessionSignal(`${userAgent}:${dayBucket}`);

    await recordArticleView(articleId, {
      referrer: request.headers.get("referer") ?? undefined,
      sessionHash,
    });

    return NextResponse.json({ ok: true });
  });
}
