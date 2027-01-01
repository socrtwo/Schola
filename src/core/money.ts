import type { Cents } from './model';

/**
 * Money helpers. All arithmetic is done on integer cents; dollars exist only
 * at the edges (what a person types, what is printed).
 */

/** Convert a dollar number from legacy data (e.g. 85 or 12.5) to integer cents. */
export function dollarsToCents(dollars: number): Cents {
  if (!Number.isFinite(dollars)) return 0;
  return Math.round(dollars * 100);
}

/**
 * Parse what a person typed into a money box ("85", "$1,250.50", " 12.5 ").
 * Returns integer cents, or null when the text is not a valid amount.
 * Negative amounts are rejected unless `allowNegative` is set.
 */
export function parseMoney(input: string, opts: { allowNegative?: boolean } = {}): Cents | null {
  const s = String(input ?? '').trim();
  // Optional accounting parentheses, at most one minus sign (before or after the $),
  // digits with optional thousands separators, and up to two decimals.
  const m = /^(\()?\s*(-)?\s*\$?\s*(-)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d{0,2})?)\s*(\))?$/.exec(s);
  if (!m) return null;
  const [, open, minusA, minusB, digits, close] = m;
  if (!!open !== !!close) return null;
  const signs = [open, minusA, minusB].filter(Boolean).length;
  if (signs > 1 || digits === '' || digits === '.') return null;
  const [whole = '0', frac = ''] = digits.replace(/,/g, '').split('.');
  const cents = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) return null;
  const negative = signs === 1;
  if (negative && cents !== 0 && !opts.allowNegative) return null;
  return negative && cents !== 0 ? -cents : cents;
}

/** "$1,234.50" (or "-$5.00"). */
export function formatCents(cents: Cents): string {
  const n = Math.round(Number.isFinite(cents) ? cents : 0);
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = String(abs % 100).padStart(2, '0');
  return `${n < 0 ? '-' : ''}$${whole}.${frac}`;
}

/** Plain decimal for CSV / input boxes: "1234.50". No currency sign, no separators. */
export function centsToDecimal(cents: Cents): string {
  const n = Math.round(Number.isFinite(cents) ? cents : 0);
  const abs = Math.abs(n);
  return `${n < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** "$85" when whole dollars, otherwise "$85.50". For price tags. */
export function formatPrice(cents: Cents): string {
  return cents % 100 === 0 ? formatCents(cents).replace(/\.00$/, '') : formatCents(cents);
}

/** "$85", "Free". */
export function priceText(cents: Cents): string {
  return cents === 0 ? 'Free' : formatPrice(cents);
}

export function sumCents(values: Iterable<Cents>): Cents {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/**
 * Apply `amountCents` to a list of charges in order, filling each before moving
 * to the next. Returns what was applied to each charge and what is left over
 * (an overpayment). Nothing is ever lost: applied + remainder === amount.
 */
export function allocateSequential(
  amountCents: Cents,
  charges: { key: string; dueCents: Cents }[],
): { applied: { key: string; amountCents: Cents }[]; remainderCents: Cents } {
  let left = Math.max(0, amountCents);
  const applied: { key: string; amountCents: Cents }[] = [];
  for (const c of charges) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, c.dueCents));
    if (take > 0) {
      applied.push({ key: c.key, amountCents: take });
      left -= take;
    }
  }
  return { applied, remainderCents: left };
}
