import type { Author, Category, Tag } from "@/types";
import { Prisma } from "@prisma/client";
import { isDatabaseConfigured, getPrisma } from "@/lib/db";
import { mockAuthors, mockCategories, mockTags, sportInScopeAuthor } from "@/lib/mock-data/taxonomy";

export async function getCategories(): Promise<Category[]> {
  if (isDatabaseConfigured()) return getPrisma().category.findMany({ orderBy: { name: "asc" } });
  return mockCategories;
}

export async function getCategoryBySlug(slug: string): Promise<Category | null> {
  if (isDatabaseConfigured()) return getPrisma().category.findUnique({ where: { slug } });
  return mockCategories.find((c) => c.slug === slug) ?? null;
}

export async function createCategory(input: { name: string; slug: string; sport?: Category["sport"] }) {
  if (isDatabaseConfigured()) return getPrisma().category.create({ data: input });
  const category: Category = { id: `cat-${Date.now()}`, description: null, ...input };
  mockCategories.push(category);
  return category;
}

export async function getTags(): Promise<Tag[]> {
  if (isDatabaseConfigured()) return getPrisma().tag.findMany({ orderBy: { name: "asc" } });
  return mockTags;
}

export async function getTagBySlug(slug: string): Promise<Tag | null> {
  if (isDatabaseConfigured()) return getPrisma().tag.findUnique({ where: { slug } });
  return mockTags.find((t) => t.slug === slug) ?? null;
}

export async function createTag(input: { name: string; slug: string }) {
  if (isDatabaseConfigured()) return getPrisma().tag.create({ data: input });
  const tag: Tag = { id: `tag-${Date.now()}`, ...input };
  mockTags.push(tag);
  return tag;
}

export async function getAuthors(): Promise<Author[]> {
  if (isDatabaseConfigured()) return [await getSportInScopeAuthor()];
  return mockAuthors;
}

export async function getSportInScopeAuthor(): Promise<Author> {
  if (!isDatabaseConfigured()) return sportInScopeAuthor;

  try {
    return await getPrisma().author.upsert({
      where: { slug: sportInScopeAuthor.slug },
      update: {},
      create: {
        id: sportInScopeAuthor.id,
        name: sportInScopeAuthor.name,
        slug: sportInScopeAuthor.slug,
        bio: sportInScopeAuthor.bio,
        title: sportInScopeAuthor.title,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const author = await getPrisma().author.findUnique({ where: { slug: sportInScopeAuthor.slug } });
      if (author) return author;
    }
    throw error;
  }
}

export async function getAuthorBySlug(slug: string): Promise<Author | null> {
  if (slug !== sportInScopeAuthor.slug) return null;
  return getSportInScopeAuthor();
}
