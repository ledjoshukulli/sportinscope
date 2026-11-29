"use client";

import { useEffect } from "react";
import { trackArticleView } from "@/lib/view-tracking";

/**
 * Fires a single fire-and-forget POST to record a view once the article
 * detail page mounts on the client. Rendered with no visible output — it
 * exists purely as a side-effect trigger, kept separate from the (server)
 * article page so the page itself can stay a server component.
 */
export function ViewTracker({ slug }: { slug: string }) {
  useEffect(() => {
    void trackArticleView(slug);
  }, [slug]);

  return null;
}
