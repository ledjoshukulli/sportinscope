import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getArticleById } from "@/lib/content/articles";
import { getCategories, getTags } from "@/lib/content/taxonomy";
import { getAllTeams } from "@/lib/content/teams";
import { getAllLeagues } from "@/lib/content/leagues";
import { getPlayerOptions } from "@/lib/content/players";
import { buildMetadata } from "@/lib/seo";
import { ArticleForm } from "@/components/admin/article-form";

export const metadata: Metadata = buildMetadata({
  title: "Edit Article",
  description: "Edit a SportInScope article.",
  path: "/admin/articles",
  noIndex: true,
});

interface EditArticlePageProps {
  params: Promise<{ id: string }>;
}

export default async function EditArticlePage({ params }: EditArticlePageProps) {
  const { id } = await params;
  const [article, categories, tags, teams, leagues, players] = await Promise.all([
    getArticleById(id),
    getCategories(),
    getTags(),
    getAllTeams(),
    getAllLeagues(),
    getPlayerOptions(),
  ]);

  if (!article) notFound();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold tracking-tight">Edit Article</h1>
      <ArticleForm
        article={article}
        categories={categories}
        tags={tags}
        teams={teams}
        leagues={leagues}
        players={players}
      />
    </div>
  );
}
