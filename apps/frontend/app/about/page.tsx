import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@tsumi/ui/components/logo";

import { ThemeToggle } from "@/components/theme-toggle";
import { postErrandHref } from "@/lib/app-links";
import { type Fee, getFee } from "@/lib/fee";
import { getPublicStats, type PublicStats } from "@/lib/stats";

import styles from "../home.module.css";

export const metadata: Metadata = {
  title: "About",
  description: "Tsumi connects people in Ghana who need an errand done with ID-checked runners who can do it.",
  alternates: { canonical: "/about" },
};

const principles = (fee: Fee) => [
  {
    title: "Runners are checked",
    body: "Every runner sends us their ID and a selfie, and our team reviews them before they can take an errand.",
  },
  {
    title: "Your money is held",
    body: "You pay when you post. TsumiSafe holds the money and releases it only after you confirm the errand is done.",
  },
  {
    title: "Runners know their pay",
    body: `They keep ${fee.runnerPercent} of the price you set, and see the exact amount before they accept.`,
  },
];

function figures(stats: PublicStats) {
  const count = (n: number) => `${n.toLocaleString("en-GH")}+`;
  return [
    stats.completed_errands !== null && { value: count(stats.completed_errands), label: "Errands completed" },
    stats.active_runners !== null && { value: count(stats.active_runners), label: "Runners active in the last 30 days" },
    stats.earned_by_runners_pesewas !== null && {
      value: `GHS ${count(stats.earned_by_runners_pesewas / 100)}`,
      label: "Earned by runners",
    },
    stats.avg_rating_centi !== null && {
      value: `${(stats.avg_rating_centi / 100).toFixed(1)} out of 5`,
      label: "Average rating from customers",
    },
  ].filter((f) => f !== false);
}

export default async function AboutPage() {
  const [stats, fee] = await Promise.all([getPublicStats(), getFee()]);
  const shown = stats ? figures(stats) : [];

  return (
    <div className={`${styles.page} min-h-screen`}>
      <header className={`${styles.header} sticky top-0 z-40 border-b border-[var(--line)] backdrop-blur-md`}>
        <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5">
          <Link href="/" className="flex min-h-11 items-center">
            <Logo className="h-5 w-auto" />
          </Link>
          <ThemeToggle />
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-16 lg:py-24">
        <h1 className={`${styles.display} max-w-3xl`}>Someone you can send</h1>
        <p className={`${styles.body} mt-6 max-w-xl text-[var(--muted)]`}>
          Finding a person you trust to run an errand is hard. Tsumi connects people in Ghana who need something done
          with ID-checked runners who can do it, and holds the payment until it is.
        </p>

        {shown.length > 0 && (
          <section aria-labelledby="so-far" className="mt-20">
            <h2 id="so-far" className={styles.title}>So far</h2>
            <dl className="mt-8 grid gap-x-12 sm:grid-cols-2">
              {shown.map(({ value, label }) => (
                <div key={label} className="flex flex-col-reverse border-t border-[var(--line)] py-6">
                  <dt className={`${styles.body} mt-1 text-[var(--muted)]`}>{label}</dt>
                  <dd className={`${styles.title} ${styles.money}`}>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <section aria-labelledby="how" className="mt-20">
          <h2 id="how" className={styles.title}>What we promise</h2>
          <dl className="mt-8 grid gap-x-12 lg:grid-cols-3">
            {principles(fee).map(({ title, body }) => (
              <div key={title} className="border-t border-[var(--line)] py-6">
                <dt className={styles.headline}>{title}</dt>
                <dd className={`${styles.body} mt-1.5 text-[var(--muted)]`}>{body}</dd>
              </div>
            ))}
          </dl>
        </section>

        {!!stats?.cities.length && (
          <section aria-labelledby="where" className="mt-20">
            <h2 id="where" className={styles.title}>Where we run</h2>
            <p className={`${styles.body} mt-4 max-w-xl text-[var(--muted)]`}>
              {new Intl.ListFormat("en", { type: "conjunction" }).format(stats.cities)}.
            </p>
          </section>
        )}

        <div className="mt-20 flex flex-col gap-3 border-t border-[var(--line)] pt-10 sm:flex-row">
          <a
            href={postErrandHref}
            className="inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--brand)] px-6 font-semibold text-[var(--brand-fg)] transition-colors hover:bg-[var(--brand-ink)]"
          >
            Post an errand
          </a>
          <Link
            href="/become-a-runner"
            className="inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] px-6 font-semibold transition-colors hover:bg-[var(--field)]"
          >
            Become a runner
          </Link>
        </div>
      </main>
    </div>
  );
}
