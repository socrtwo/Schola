/**
 * Offering numbers from numbering series (see NumberingSeries in model.ts).
 * Any scheme can be expressed: "{term.seq}{n:00}" (100–135, 150–160 …),
 * "{term.code}-{n}" (F26-1, F26-2 …), "ART-{n:000}", or plain "{n}".
 * People may always type a number by hand instead.
 */
import type { ID, NumberingSeries, Offering, Term } from './model';

type Token =
  | { kind: 'text'; value: string }
  | { kind: 'n'; pad: number }
  | { kind: 'term.seq' } | { kind: 'term.code' } | { kind: 'yyyy' } | { kind: 'yy' };

const TOKEN_RE = /\{([^{}]*)\}/g;

/** Splits a pattern into tokens; throws with a plain message on an unknown token. */
export function parsePattern(pattern: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of pattern.matchAll(TOKEN_RE)) {
    if (m.index! > last) out.push({ kind: 'text', value: pattern.slice(last, m.index) });
    const body = m[1].trim();
    const nm = /^n(?::(0+))?$/.exec(body);
    if (nm) out.push({ kind: 'n', pad: nm[1]?.length ?? 0 });
    else if (body === 'term.seq' || body === 'term.code' || body === 'yyyy' || body === 'yy') out.push({ kind: body });
    else throw new Error(`Unknown part "{${body}}". Use {n}, {n:00}, {term.seq}, {term.code}, {yyyy} or {yy}.`);
    last = m.index! + m[0].length;
  }
  if (last < pattern.length) out.push({ kind: 'text', value: pattern.slice(last) });
  return out;
}

/** null when the pattern is usable, otherwise a message to show. */
export function validatePattern(pattern: string): string | null {
  if (!pattern.trim()) return 'Enter a pattern, for example {term.seq}{n:00}.';
  try {
    const tokens = parsePattern(pattern);
    if (!tokens.some(t => t.kind === 'n')) return 'The pattern must include {n} (the running number).';
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export function formatNumber(series: Pick<NumberingSeries, 'pattern'>, term: Pick<Term, 'sequence' | 'code' | 'startDate'> | null, n: number): string {
  const year = term?.startDate?.slice(0, 4) ?? '';
  return parsePattern(series.pattern).map(t => {
    switch (t.kind) {
      case 'text': return t.value;
      case 'n': return String(n).padStart(t.pad, '0');
      case 'term.seq': return term ? String(term.sequence) : '';
      case 'term.code': return term?.code ?? '';
      case 'yyyy': return year;
      case 'yy': return year.slice(2);
    }
  }).join('');
}

/** The first active series for an offering kind: one listing the kind, else one for any kind. */
export function seriesForKind(kind: string, series: readonly NumberingSeries[]): NumberingSeries | undefined {
  const active = series.filter(s => s.active);
  return active.find(s => s.kinds.includes(kind)) ?? active.find(s => s.kinds.length === 0);
}

/**
 * The next free number in a series: the smallest n from `start` (up to `end`)
 * whose formatted number is not already used. null when the series is full.
 */
export function nextNumber(
  series: NumberingSeries, term: Term | null, usedNumbers: Iterable<string>,
): string | null {
  const used = new Set([...usedNumbers].map(s => s.trim()));
  const end = series.end ?? series.start + 100_000;
  for (let n = series.start; n <= end; n++) {
    const candidate = formatNumber(series, term, n);
    if (!used.has(candidate)) return candidate;
  }
  return null;
}

/** Numbers already used by offerings in the same term (all terms when the series does not restart per term). */
export function usedNumbers(offerings: readonly Offering[], termId: ID | null, perTerm: boolean, exceptId?: ID): string[] {
  return offerings
    .filter(o => o.id !== exceptId && o.status !== 'archived' && (!perTerm || o.termId === termId))
    .map(o => o.number);
}

/** Another offering in the same term already has this number. */
export function numberTaken(number: string, termId: ID | null, offerings: readonly Offering[], exceptId?: ID): boolean {
  const n = number.trim();
  return !!n && offerings.some(o => o.id !== exceptId && o.termId === termId && o.status !== 'archived' && o.number.trim() === n);
}
