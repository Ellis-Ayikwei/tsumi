import Link from "next/link";
import { Logo } from "@tsumi/ui/components/logo";
import handover from "@tsumi/ui/images/handover.webp";
import runnerNight from "@tsumi/ui/images/runner-night.webp";

import { HomeErrandForm } from "@/components/home-errand-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { postErrandHref, signInHref } from "@/lib/app-links";

import errandDelivery from "./errand-delivery.webp";
import errandPickup from "./errand-pickup.webp";
import errandQueue from "./errand-queue.webp";
import errandShopping from "./errand-shopping.webp";
import styles from "./home.module.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

// Example errand shown in the ticket. Fee split follows the platform rule:
// 15% of the price, floored, and the runner gets the rest (4500 -> 675 + 3825).
const EXAMPLE = {
  title: "Buy medicine at the pharmacy",
  route: "Osu to Airport Residential",
  price: "GHS 45.00",
  runnerGets: "GHS 38.25",
  fee: "GHS 6.75",
};

const TICKET_STEPS: { label: string; state: "done" | "now" | "next" }[] = [
  { label: `Posted. ${EXAMPLE.price} moved to TsumiSafe`, state: "done" },
  { label: "Runner accepted", state: "done" },
  { label: "On the way", state: "now" },
  { label: "You confirm, runner is paid", state: "next" },
];

const HOW = [
  {
    title: "You post the errand",
    body: "Say what you need and where, set your price and pay. The money moves into TsumiSafe, not to the runner.",
  },
  {
    title: "A verified runner accepts",
    body: "Only runners whose ID our team has reviewed can see and accept errands. You see who is coming before they arrive.",
  },
  {
    title: "They get it done",
    body: "Follow each stage in the app, and call your runner directly while the errand is active.",
  },
  {
    title: "You confirm, they get paid",
    body: `The runner receives your price minus Tsumi's 15% fee. On a ${EXAMPLE.price} errand, that is ${EXAMPLE.runnerGets} to the runner.`,
  },
];

const ERRANDS = [
  {
    image: errandDelivery,
    alt: "A runner hands an envelope and a charger to a man in his office.",
    name: "Deliveries",
    examples: "Parcels, documents, food, the charger you left at the office.",
  },
  {
    image: errandPickup,
    alt: "A tailor passes a finished wax-print dress to a runner from his kiosk.",
    name: "Pickups",
    examples: "A repaired laptop, an order from your tailor, a parcel from the post office.",
  },
  {
    image: errandShopping,
    alt: "A runner checks a shopping list while a market woman fills the basket with tomatoes.",
    name: "Shopping",
    examples: "Groceries from Makola, medicine, a gas refill.",
  },
  {
    image: errandQueue,
    alt: "A runner holding forms waits second in a queue at an office window.",
    name: "Anything else",
    examples: "Queue at an office, pay a bill, drop off your laundry.",
  },
];

const RUNNER_POINTS = [
  "Keep 85% of every errand price. You see exactly what you'll earn before you accept.",
  "Withdraw your earnings to your mobile money number.",
  "Take up to three errands at a time and choose the ones that fit your route.",
  "Get verified once: upload your ID and a selfie, and our team reviews them.",
];

const QUESTIONS = [
  {
    q: "Who holds my money?",
    a: "TsumiSafe, Tsumi's escrow. Your payment stays there from the moment you post until you confirm the errand is done, cancel it, or support settles a reported problem.",
  },
  {
    q: "What does it cost?",
    a: "You set the price of each errand. Tsumi's 15% fee comes out of that price, so you pay exactly what you set and nothing more.",
  },
  {
    q: "How are runners checked?",
    a: "Every runner uploads a government ID and a selfie, and our team reviews both before they can accept errands.",
  },
  {
    q: "What if the errand isn't done properly?",
    a: "Don't confirm it. Report a problem from the errand screen and the money stays held while support reviews it. If you cancel before the runner starts, the full amount returns to your Tsumi wallet.",
  },
  {
    q: "How do I pay?",
    a: "Top up your Tsumi wallet with mobile money or card through Paystack, then pay for errands from your wallet in Ghana cedis.",
  },
];

const FOOTER_LINKS = [
  { href: "/about", label: "About" },
  { href: "/pricing", label: "Pricing" },
  { href: "/trust", label: "Trust and safety" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Tsumi",
  url: siteUrl,
  logo: new URL("/apple-icon.png", siteUrl).href,
  description: "Errands and deliveries in Ghana by ID-checked runners. Payment is held in escrow until the customer confirms.",
  address: { "@type": "PostalAddress", addressLocality: "Accra", addressCountry: "GH" },
  contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: "support@tsumi.gh" },
};

const brandButton =
  "inline-flex items-center justify-center rounded-xl bg-[var(--brand)] font-semibold text-[var(--brand-fg)] transition-colors hover:bg-[var(--brand-ink)]";

export default function Home() {
  return (
    <div className={`${styles.page} min-h-screen`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <header className={`${styles.header} sticky top-0 z-40 border-b border-[var(--line)] backdrop-blur-md`}>
        <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-5 sm:gap-6">
          <Link href="/" className="flex min-h-11 items-center">
            <Logo className="h-5 w-auto" />
          </Link>
          <div className="hidden items-center gap-2 text-[15px] text-[var(--muted)] md:flex">
            <a href="#how-it-works" className="flex min-h-11 items-center px-3 hover:text-[var(--ink)]">How it works</a>
            <a href="#runners" className="flex min-h-11 items-center px-3 hover:text-[var(--ink)]">Become a runner</a>
            <a href="#questions" className="flex min-h-11 items-center px-3 hover:text-[var(--ink)]">Questions</a>
          </div>
          <div className="flex items-center sm:gap-2">
            <ThemeToggle />
            <a href={signInHref} className="flex h-11 items-center whitespace-nowrap rounded-lg px-1.5 text-[15px] font-medium hover:bg-black/5 sm:px-3">
              Sign in
            </a>
            <a href={postErrandHref} className={`${brandButton} h-11 whitespace-nowrap px-2.5 text-[15px] sm:px-4`}>
              Post an errand
            </a>
          </div>
        </nav>
      </header>

      <main>
        <div className="relative">
        {/* Plain img: the Cloudflare build has no image optimizer, so the file is already sized and compressed. */}
        <img
          src={handover.src}
          width={handover.width}
          height={handover.height}
          fetchPriority="high"
          alt="A Tsumi runner in a green shirt hands a paper bag to a customer at her gate in Accra. She has her phone ready to confirm."
          className="block h-56 w-full object-cover object-[50%_45%] sm:h-96 lg:absolute lg:inset-y-0 lg:right-0 lg:h-full lg:w-[42%]"
        />
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-10 lg:pt-20">
          <div className="lg:w-[56%]">
            <h1 className={`${styles.display} text-balance`}>
              Send someone. Pay when it&apos;s done.
            </h1>
            <p className={`${styles.body} mt-5 max-w-[34rem] text-[var(--muted)]`}>
              Tsumi runners pick up, shop, queue and deliver for you across Ghana. Your payment waits with TsumiSafe,
              and the runner is paid only after you confirm the job is done.
            </p>
            <HomeErrandForm />
            <p className={`${styles.caption} mt-4 text-[var(--muted)]`}>
              You set the price on the next step. Pay with mobile money or card through Paystack.
            </p>
          </div>
        </section>
        </div>

        <section id="how-it-works" className="border-t border-[var(--line)] bg-[var(--surface)]">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className={styles.title}>Where your money is at every step</h2>
              <figure className="mt-10" aria-label="Example errand showing where the money is held">
                <div className={`${styles.ticket} p-6`}>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-semibold">{EXAMPLE.title}</p>
                      <p className="mt-0.5 text-sm text-[var(--muted)]">{EXAMPLE.route}</p>
                    </div>
                    <p className={`${styles.money} whitespace-nowrap text-lg font-bold`}>{EXAMPLE.price}</p>
                  </div>

                  <div className="mt-8">
                    <div className={styles.track} aria-hidden>
                      <div className={styles.trackFill} />
                      <span className={styles.node} style={{ left: "0%" }} />
                      <span className={`${styles.node} ${styles.nodeHeld}`} style={{ left: "50%" }} />
                      <span className={styles.node} style={{ left: "100%" }} />
                      <span className={`${styles.chip} ${styles.money}`}>{EXAMPLE.price}</span>
                    </div>
                    <div className="mt-5 grid grid-cols-3 text-sm">
                      <span>You</span>
                      <span className="text-center font-semibold">TsumiSafe</span>
                      <span className="text-right text-[var(--muted)]">Runner</span>
                    </div>
                    <p className="mt-2 text-center text-sm text-[var(--muted)]">Held until you confirm.</p>
                  </div>

                  <ol className="mt-6 space-y-3 border-t border-[var(--line)] pt-5 text-[15px]">
                    {TICKET_STEPS.map((s) => (
                      <li
                        key={s.label}
                        className={`flex items-center gap-3 ${s.state === "next" ? "text-[var(--muted)]" : ""}`}
                      >
                        <span
                          aria-hidden
                          className={`h-3 w-3 shrink-0 rounded-full border-2 ${
                            s.state === "done"
                              ? "border-[var(--brand)] bg-[var(--brand)]"
                              : s.state === "now"
                                ? "border-[var(--brand)] bg-[var(--card)]"
                                : "border-[var(--line)] bg-[var(--card)]"
                          }`}
                        />
                        <span className={s.state === "now" ? "font-semibold" : undefined}>{s.label}</span>
                      </li>
                    ))}
                  </ol>

                  <dl className={`${styles.money} mt-5 grid grid-cols-2 gap-y-1 rounded-xl bg-[var(--field)] px-4 py-3 text-sm`}>
                    <dt className="text-[var(--muted)]">Runner receives</dt>
                    <dd className="text-right font-medium">{EXAMPLE.runnerGets}</dd>
                    <dt className="text-[var(--muted)]">Tsumi fee (15%)</dt>
                    <dd className="text-right font-medium">{EXAMPLE.fee}</dd>
                  </dl>
                </div>
              </figure>
              <div className="mt-8 border-l-2 border-[var(--ink)] pl-5">
                <p className="font-semibold">If something goes wrong</p>
                <p className="mt-2 leading-relaxed text-[var(--muted)]">
                  Report a problem before you confirm and the money stays held while Tsumi support reviews it. Cancel
                  before the runner starts and the full amount returns to your wallet.
                </p>
              </div>
            </div>
            <ol className="divide-y divide-[var(--line)] self-start border-y border-[var(--line)] lg:col-span-6 lg:col-start-7">
              {HOW.map((step, i) => (
                <li key={step.title} className="grid grid-cols-[3rem_1fr] gap-2 py-7">
                  <span className={`${styles.title} ${styles.money} text-[var(--brand)]`} aria-hidden>
                    {i + 1}
                  </span>
                  <div>
                    <h3 className={styles.headline}>{step.title}</h3>
                    <p className={`${styles.body} mt-1.5 max-w-[36rem] text-[var(--muted)]`}>{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20">
          <h2 className={`${styles.title} max-w-xl`}>What people send runners for</h2>
          <ul className="mt-10 grid gap-x-6 gap-y-12 sm:grid-cols-2">
            {ERRANDS.map((e) => (
              <li key={e.name}>
                <img
                  src={e.image.src}
                  width={e.image.width}
                  height={e.image.height}
                  loading="lazy"
                  alt={e.alt}
                  className="block h-auto w-full rounded-2xl"
                />
                <h3 className={`${styles.headline} mt-5`}>{e.name}</h3>
                <p className={`${styles.body} mt-1.5 text-[var(--muted)]`}>{e.examples}</p>
              </li>
            ))}
          </ul>
          <a href={postErrandHref} className={`${brandButton} mt-12 h-12 px-6`}>
            Post an errand
          </a>
        </section>

        <section id="runners" className={styles.night}>
          <div className="mx-auto grid max-w-6xl gap-12 px-5 pt-20 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className={styles.title}>Run errands on your own time</h2>
              <p className={`${styles.body} mt-5 max-w-md opacity-70`}>
                Know your city and want flexible work? Pick up errands near you and get paid when each one is done.
              </p>
              <Link
                href="/become-a-runner"
                className="mt-8 inline-flex h-12 items-center justify-center rounded-xl bg-white px-6 font-semibold text-[#141414] transition-opacity hover:opacity-90"
              >
                Become a runner
              </Link>
            </div>
            <ul className="divide-y divide-white/15 border-y border-white/15 lg:col-span-6 lg:col-start-7">
              {RUNNER_POINTS.map((point) => (
                <li key={point} className={`${styles.body} py-5 opacity-85`}>
                  {point}
                </li>
              ))}
            </ul>
          </div>
          <div className={`${styles.nightScene} mt-10`}>
            <img
              src={runnerNight.src}
              width={runnerNight.width}
              height={runnerNight.height}
              loading="lazy"
              alt="A runner walks home at night, smiling at her phone, past a food seller, a lit kiosk and a taxi."
              className="block h-80 w-full object-cover object-[36%_100%] sm:h-[46vw] sm:max-h-[52rem]"
            />
          </div>
        </section>

        <section id="questions" className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-12">
          <h2 className={`${styles.title} lg:col-span-4`}>Before your first errand</h2>
          <div className="divide-y divide-[var(--line)] border-y border-[var(--line)] lg:col-span-7 lg:col-start-6">
            {QUESTIONS.map(({ q, a }) => (
              <details key={q} className="group py-5">
                <summary className={`${styles.headline} flex min-h-11 cursor-pointer list-none items-center justify-between gap-4`}>
                  {q}
                  <span aria-hidden className="text-2xl font-normal text-[var(--muted)] group-open:rotate-45 motion-safe:transition-transform">
                    +
                  </span>
                </summary>
                <p className={`${styles.body} mt-3 max-w-[38rem] text-[var(--muted)]`}>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--line)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-12 md:flex-row md:justify-between">
          <div>
            <Logo className="h-6 w-auto" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-[var(--muted)]">
              Errands and deliveries in Ghana, paid through escrow.
            </p>
            <a href="mailto:support@tsumi.gh" className="mt-2 flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">
              support@tsumi.gh
            </a>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-12 text-sm sm:grid-cols-3">
            {FOOTER_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="flex min-h-11 items-center text-[var(--muted)] hover:text-[var(--ink)]">
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
        <p className="mx-auto max-w-6xl px-5 pb-8 text-xs text-[var(--muted)]">
          &copy; {new Date().getFullYear()} Tsumi. Payments are processed by Paystack.
        </p>
      </footer>
    </div>
  );
}
