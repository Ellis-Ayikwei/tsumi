"use client";

import { useLayoutEffect } from "react";

import { drafts, parseHandoff } from "@/lib/draft";

/**
 * Takes `#new` or `#draft=...` from the marketing site's link. It runs as a
 * layout effect in the root layout so the hash is read before the session gate
 * redirects to login and drops it. The home page then opens the errand sheet.
 */
export function DraftImport() {
  useLayoutEffect(() => {
    const { hash, pathname, search } = window.location;
    if (hash !== "#new" && !hash.startsWith("#draft=")) return;
    if (hash === "#new") drafts.markResume();
    else {
      const draft = parseHandoff(hash.slice("#draft=".length));
      if (draft) {
        drafts.save(draft);
        drafts.markResume();
      }
    }
    window.history.replaceState(window.history.state, "", pathname + search);
  }, []);
  return null;
}
