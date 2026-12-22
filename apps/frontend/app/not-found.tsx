import Link from "next/link";

import { Logo } from "@tsumi/ui/components/logo";

import styles from "./home.module.css";

export default function NotFound() {
  return (
    <main className={`${styles.page} flex min-h-screen flex-col items-center justify-center px-5 text-center`}>
      <Logo className="mb-8 h-6 w-auto" />
      <h1 className={styles.title}>Page not found</h1>
      <p className={`${styles.body} mt-4 max-w-sm text-[var(--muted)]`}>This page does not exist or has moved.</p>
      <Link href="/" className="mt-8 inline-flex h-12 items-center justify-center rounded-xl bg-[var(--brand)] px-6 font-semibold text-[var(--brand-fg)] transition-colors hover:bg-[var(--brand-ink)]">
        Go home
      </Link>
    </main>
  );
}
