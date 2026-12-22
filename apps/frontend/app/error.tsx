"use client";

import styles from "./home.module.css";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className={`${styles.page} flex min-h-screen flex-col items-center justify-center px-5 text-center`}>
      <h1 className={styles.title}>Something went wrong</h1>
      <p className={`${styles.body} mt-4 max-w-sm text-[var(--muted)]`}>This page could not load.</p>
      <button type="button" onClick={reset} className="mt-8 inline-flex h-12 items-center justify-center rounded-xl bg-[var(--brand)] px-6 font-semibold text-[var(--brand-fg)] transition-colors hover:bg-[var(--brand-ink)]">
        Try again
      </button>
    </main>
  );
}
