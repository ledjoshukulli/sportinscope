const COOLDOWN_MS = 5 * 60 * 1000;

export async function trackArticleView(slug: string): Promise<void> {
  const key = `article-view:${slug}`;
  const now = Date.now();
  let storage: Storage | undefined;
  try {
    storage = window.sessionStorage;
    const previous = Number(storage.getItem(key));
    if (previous > 0 && now >= previous && now - previous < COOLDOWN_MS) return;
    storage.setItem(key, String(now));
  } catch {
    console.warn("Article view cooldown storage unavailable; recording view without deduplication.");
    storage = undefined;
  }

  try {
    const response = await fetch(`/api/articles/${encodeURIComponent(slug)}/view`, { method: "POST" });
    if (!response.ok) throw new Error(`View request failed with status ${response.status}`);
  } catch (error) {
    if (storage) {
      try {
        if (storage.getItem(key) === String(now)) storage.removeItem(key);
      } catch {
        console.warn("Could not clear the article view cooldown after a failed request.");
      }
    }
    console.warn("Could not record article view.", error);
  }
}
