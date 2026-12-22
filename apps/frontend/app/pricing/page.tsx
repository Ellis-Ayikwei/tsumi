import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@tsumi/ui/components/logo";

import { ThemeToggle } from "@/components/theme-toggle";
import { postErrandHref } from "@/lib/app-links";

import styles from "../home.module.css";

export const metadata: Metadata = {
  title: "Pricing",
  description: "You set the price of each errand. Tsumi's 15% fee comes out of that price and the runner keeps 85%.",
  alternates: { canonical: "/pricing" },
};

// Fee split follows the platform rule: 15% of the price, and the runner gets the rest.
const EXAMPLES = [
  { price: "GHS 20.00", fee: "GHS 3.00", runner: "GHS 17.00" },
  { price: "GHS 45.00", fee: "GHS 6.75", runner: "GHS 38.25" },
  { price: "GHS 100.00", fee: "GHS 15.00", runner: "GHS 85.00" },
];

const QUESTIONS = [
  {
    q: "When do I pay?",
    a: "When you post. The money is held in TsumiSafe and goes to the runner only after you confirm the errand is done.",
  },
  {
    q: "What if I cancel?",
    a: "Cancel before the runner starts and the full price returns to your Tsumi wallet.",
  },
  {
    q: "Is there a subscription?",
    a: "No. You only pay for the errands you post.",
  },
  {
    q: "How are runners paid?",
    a: "Their share reaches their Tsumi wallet when the customer confirms. They can then request a withdrawal to mobile money, which our team reviews before sending.",
  },
];

export default function PricingPage() {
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
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <h1 className={styles.display}>You set the price</h1>
            <p className={`${styles.body} mt-6 max-w-md text-[var(--muted)]`}>
              Tsumi&apos;s 15% fee comes out of the price you set. The runner keeps the other 85%.
            </p>
            <a
              href={postErrandHref}
              className="mt-8 inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--brand)] px-6 font-semibold text-[var(--brand-fg)] transition-colors hover:bg-[var(--brand-ink)]"
            >
              Post an errand
            </a>
          </div>
          <table className={`${styles.money} w-full self-start text-left lg:col-span-6 lg:col-start-7`}>
            <caption className="sr-only">Example errand prices and how they are split</caption>
            <thead className="text-sm text-[var(--muted)]">
              <tr className="border-b border-[var(--line)]">
                <th scope="col" className="py-3 pr-3 font-medium">You pay</th>
                <th scope="col" className="py-3 pr-3 font-medium">Tsumi fee</th>
                <th scope="col" className="py-3 text-right font-medium">Runner receives</th>
              </tr>
            </thead>
            <tbody>
              {EXAMPLES.map((example) => (
                <tr key={example.price} className="border-b border-[var(--line)]">
                  <td className="whitespace-nowrap py-5 pr-3 font-semibold">{example.price}</td>
                  <td className="whitespace-nowrap py-5 pr-3 text-[var(--muted)]">{example.fee}</td>
                  <td className="whitespace-nowrap py-5 text-right font-semibold">{example.runner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className={`${styles.title} mt-20`}>Questions about paying</h2>
        <dl className="mt-8 grid gap-x-12 sm:grid-cols-2">
          {QUESTIONS.map(({ q, a }) => (
            <div key={q} className="border-t border-[var(--line)] py-6">
              <dt className={styles.headline}>{q}</dt>
              <dd className={`${styles.body} mt-1.5 text-[var(--muted)]`}>{a}</dd>
            </div>
          ))}
        </dl>
      </main>
    </div>
  );
}
