/** All money is integer pesewas (GHS minor units). No floats touch amounts. */

export function formatGhs(pesewas: number): string {
  const sign = pesewas < 0 ? "-" : "";
  const abs = Math.abs(pesewas);
  const major = Math.trunc(abs / 100).toLocaleString("en-GH");
  const minor = String(abs % 100).padStart(2, "0");
  return `${sign}GHS ${major}.${minor}`;
}

/** "12.5" -> 1250, "-3" -> -300. Returns null for anything that is not a GHS amount with up to 2 decimals. */
export function parseGhsToPesewas(input: string): number | null {
  const value = input.trim().replace(/,/g, "");
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const pesewas = Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(pesewas)) return null;
  return match[1] ? -pesewas : pesewas;
}

/** What goes in a box for pesewas or basis points: 2500 is "25" and 2550 is "25.50". */
export function asTyped(hundredths: number): string {
  if (hundredths % 100 === 0) return String(hundredths / 100);
  return `${Math.trunc(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")}`;
}

/** Tsumi's fee on an amount, as split_commission() on the API works it out: whole pesewas, rounded down. */
export function feeOf(pesewas: number, commissionBps: number): number {
  return Math.floor((pesewas * commissionBps) / 10_000);
}
