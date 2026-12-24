import { formatGhs } from "./money";
import { getPublicStats } from "./stats";

// What Tsumi started with. Shown when the API can't be reached.
const STARTING_FEE_BPS = 1500;

/** Tsumi's fee, as an owner last set it in the admin, in the forms the pages print. */
export async function getFee() {
  const bps = (await getPublicStats())?.commission_bps ?? STARTING_FEE_BPS;
  return {
    percent: `${bps / 100}%`,
    runnerPercent: `${(10_000 - bps) / 100}%`,
    /** Who gets what of an errand's price. The fee is rounded down, as the API does, and the runner gets the rest. */
    split(pricePesewas: number) {
      const feePesewas = Math.floor((pricePesewas * bps) / 10_000);
      return {
        price: formatGhs(pricePesewas),
        fee: formatGhs(feePesewas),
        runner: formatGhs(pricePesewas - feePesewas),
      };
    },
  };
}

export type Fee = Awaited<ReturnType<typeof getFee>>;

/** Why become a runner: on the home page and on the page about it. */
export const runnerPoints = (fee: Fee) => [
  `Keep ${fee.runnerPercent} of every errand price. You see exactly what you'll earn before you accept.`,
  "Withdraw your earnings to your mobile money number.",
  "Choose the errands that fit your route.",
  "Get verified once: upload your ID and a selfie, and our team reviews them.",
];
