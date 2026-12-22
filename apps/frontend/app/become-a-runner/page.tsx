import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@tsumi/ui/components/logo";

import { ThemeToggle } from "@/components/theme-toggle";

import styles from "../home.module.css";

export const metadata: Metadata = {
  title: "Become a runner",
  description:
    "Run errands on your own time in Ghana. Keep 85% of every errand price and withdraw to mobile money.",
};

const agentApp = process.env.NEXT_PUBLIC_AGENT_APP_URL;

const POINTS = [
  "Keep 85% of every errand price. You see exactly what you'll earn before you accept.",
  "Withdraw your earnings to your mobile money number.",
  "Take up to three errands at a time and choose the ones that fit your route.",
  "Get verified once: upload your ID and a selfie, and our team reviews them.",
];

const brandButton =
  "inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--brand)] px-6 font-semibold text-[var(--brand-fg)] transition-colors hover:bg-[var(--brand-ink)]";

export default function BecomeARunnerPage() {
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

      <main className="mx-auto grid max-w-6xl gap-12 px-5 py-16 lg:grid-cols-12 lg:py-24">
        <div className="lg:col-span-6">
          <h1 className={styles.display}>Run errands on your own time</h1>
          <p className={`${styles.body} mt-6 max-w-md text-[var(--muted)]`}>
            Know your city and want flexible work? Pick up errands near you and get paid when each one is done.
          </p>
          {agentApp ? (
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a href={`${agentApp}/signup`} className={brandButton}>
                Start your application
              </a>
              <a
                href={`${agentApp}/login`}
                className="inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] px-6 font-semibold transition-colors hover:bg-[var(--field)]"
              >
                Already applied? Sign in
              </a>
            </div>
          ) : (
            <p className={`${styles.body} mt-8 font-semibold`}>
              Runner sign-up opens soon.{" "}
              <Link href="/contact" className="underline underline-offset-4">
                Contact us
              </Link>{" "}
              to hear when it does.
            </p>
          )}
        </div>
        <ul className="divide-y divide-[var(--line)] border-y border-[var(--line)] lg:col-span-5 lg:col-start-8">
          {POINTS.map((point) => (
            <li key={point} className={`${styles.body} py-5`}>
              {point}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
