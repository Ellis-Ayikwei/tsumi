import type { Metadata } from "next";
import Link from "next/link";

import { SiteHeader } from "@/components/site-header";
import { agentApp, customerApp } from "@/lib/app-links";

import styles from "../home.module.css";

export const metadata: Metadata = {
  title: "Delete your account",
  description: "How to delete your Tsumi account, what we erase and what we keep. You have 30 days to change your mind.",
  alternates: { canonical: "/delete-account" },
};

// Google Play links here from the Tsumi apps' store pages. The 30 days are RECOVERY_DAYS in the
// API (apps/User/deletion.py), and erase() in the same file is what the two lists describe.
const steps = [
  {
    title: "Open Delete account",
    text: `In the Tsumi app it's under Profile.${customerApp && agentApp ? " Here, use the button for your kind of account and sign in." : ""}`,
  },
  {
    title: "Settle what is still open",
    text: "Finish or cancel your errands first. Money in your wallet goes to the mobile money number you give us.",
  },
  {
    title: "Confirm with your password",
    text: "We switch your account off straight away and sign you out on all your devices.",
  },
  {
    title: "Change your mind within 30 days",
    text: "Until then nothing is erased. Sign in and choose Keep my account.",
  },
  {
    title: "After 30 days it's gone",
    text: "We erase it for good and email you when that is done.",
  },
];

const erased = [
  "Your name, email address and phone number",
  "Your ID document, ID number and selfie, if you are a runner",
  "The titles, notes and addresses of your errands",
  "Your chats, with their photos and voice notes",
  "What you wrote in reviews and problem reports",
  "Your mobile money number and your notifications",
];

const kept = [
  "The amount, date and reference of each payment. Tax law asks us to keep them for at least six years.",
  "The type, price and dates of your errands, because they are also in the other person's history.",
  "The stars you gave and got, so other people's ratings stay right.",
];

const button = "inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl px-6 font-semibold transition-colors";

export default function DeleteAccountPage() {
  return (
    <div className={`${styles.page} min-h-screen`}>
      <SiteHeader />

      <main className="mx-auto max-w-6xl px-5 py-16 lg:py-24">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <h1 className={styles.display}>Delete your Tsumi account</h1>
            <p className={`${styles.body} mt-6 max-w-md text-[var(--muted)]`}>
              You can do it yourself, in the app or on the web. You have 30 days to change your mind.
            </p>
            {customerApp && agentApp && (
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <a
                  href={`${customerApp}/delete-account`}
                  className={`${button} bg-[var(--brand)] text-[var(--brand-fg)] hover:bg-[var(--brand-ink)]`}
                >
                  Delete customer account
                </a>
                <a
                  href={`${agentApp}/delete-account`}
                  className={`${button} border border-[var(--line)] hover:bg-[var(--field)]`}
                >
                  Delete runner account
                </a>
              </div>
            )}
            <p className={`${styles.body} mt-8 max-w-md text-[var(--muted)]`}>
              If you can&apos;t sign in, write to{" "}
              <a href="mailto:support@tsumi.app" className="text-[var(--ink)] underline underline-offset-4">
                support@tsumi.app
              </a>{" "}
              from the email address of your account and we do it for you.
            </p>
          </div>

          <ol className="lg:col-span-5 lg:col-start-8">
            {steps.map(({ title, text }, i) => {
              const last = i === steps.length - 1;
              return (
                <li key={title} className="relative pb-8 pl-9 last:pb-0">
                  {!last && <span aria-hidden className="absolute -bottom-3 left-[5px] top-3 w-0.5 bg-[var(--line)]" />}
                  <span
                    aria-hidden
                    className={`absolute left-0 top-[7px] h-3 w-3 border-4 border-[var(--ink)] bg-[var(--paper)] ${last ? "rounded-[2px]" : "rounded-full"}`}
                  />
                  <p className={styles.headline}>{title}</p>
                  <p className={`${styles.body} mt-1 text-[var(--muted)]`}>{text}</p>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="mt-20 grid gap-12 lg:grid-cols-12">
          <section className="lg:col-span-6">
            <h2 className={styles.headline}>What we erase</h2>
            <ul className="mt-4 divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {erased.map((what) => (
                <li key={what} className={`${styles.body} py-4`}>
                  {what}
                </li>
              ))}
            </ul>
          </section>
          <section className="lg:col-span-5 lg:col-start-8">
            <h2 className={styles.headline}>What we keep, without your name</h2>
            <ul className="mt-4 divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {kept.map((what) => (
                <li key={what} className={`${styles.body} py-4`}>
                  {what}
                </li>
              ))}
            </ul>
            <p className={`${styles.body} mt-4 text-[var(--muted)]`}>
              Paystack, which handles card and mobile money payments, keeps its own record of them. Our{" "}
              <Link href="/privacy" className="text-[var(--ink)] underline underline-offset-4">
                Privacy policy
              </Link>{" "}
              says more.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
