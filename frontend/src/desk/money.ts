/**
 * One place for money. Two units exist in the database and must never be mixed:
 *  - reservations store MINOR units (GHS 100.00 = 10000) in total_amount_minor and discount_amount_minor
 *  - folio_items.amount, payments.amount and folios.deposit_held store plain amounts (100.00)
 * Everything below returns plain amounts unless the name says "Minor".
 */
export function toNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Number((value * 100).toPrecision(14))) / 100;
}

/** Reservation minor units -> plain amount. */
export function minorToAmount(minor: unknown): number {
  return round2(toNumber(minor) / 100);
}

/** Plain amount -> minor units (integer). */
export function amountToMinor(amount: unknown): number {
  return Math.round(Number((toNumber(amount) * 100).toPrecision(14)));
}

export function formatAmount(amount: unknown, currency = "GHS"): string {
  const n = round2(toNumber(amount));
  const whole = Number.isInteger(n);
  return `${currency} ${n.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function formatMinor(minor: unknown, currency = "GHS"): string {
  return formatAmount(minorToAmount(minor), currency);
}