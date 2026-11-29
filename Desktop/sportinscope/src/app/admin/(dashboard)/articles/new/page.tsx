import type { Metadata } from "next";
import { getCategories, getTags } from "@/lib/content/taxonomy";
import { getAllTeams } from "@/lib/content/teams";
import { getAllLeagues } from "@/lib/content/leagues";
import { getPlayerOptions } from "@/lib/content/players";
import { buildMetadata } from "@/lib/seo";
import { ArticleForm } from "@/components/admin/article-form";

export const metadata: Metadata = buildMetadata({
  title: "New Article",
  description: "Create a new SportInScope article.",
  path: "/admin/articles/new",
  noIndex: true,
});

export default async function NewArticlePage() {
  const [categories, tags, teams, leagues, players] = await Promise.all([
    getCategories(),
    getTags(),
    getAllTeams(),
    getAllLeagues(),
    getPlayerOptions(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold tracking-tight">New Article</h1>
      <ArticleForm categories={categories} tags={tags} teams={teams} leagues={leagues} players={players} />
    </div>
  );
}
