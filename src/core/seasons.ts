/** The seasons terms are named after, as people shorten them: Spring, Sprg, Spr, Sp, S. */
import type { Term } from './model';

export type Season = 'spring' | 'summer' | 'fall' | 'autumn' | 'winter';

/** Spellings by length, the usual one of each length first. */
const SPELLINGS: Record<Season, readonly (readonly string[])[]> = {
  spring: [['s'], ['sp', 'sg'], ['spr', 'spg'], ['sprg', 'sprn', 'spri'], ['sprng', 'sprin'], ['spring']],
  // One letter would be the same as for spring.
  summer: [['su', 's', 'u'], ['su', 'sm'], ['sum', 'smr'], ['sumr', 'summ', 'smmr'], ['summr', 'summe'], ['summer']],
  fall: [['f'], ['fa', 'fl'], ['fal', 'fll'], ['fall'], ['fall'], ['fall']],
  autumn: [['a'], ['au', 'at'], ['aut', 'atm'], ['autm', 'autu'], ['autmn', 'autum'], ['autumn']],
  winter: [['w'], ['wi', 'wn'], ['win', 'wtr'], ['wntr', 'wint'], ['wintr', 'winte'], ['winter']],
};
const SEASONS = Object.keys(SPELLINGS) as Season[];
/** The same time of the year under two names: a number may use the one the term does not. */
const ALSO: Partial<Record<Season, Season>> = { fall: 'autumn', autumn: 'fall' };

const spelled = (word: string, season: Season): boolean => SPELLINGS[season].some(l => l.includes(word));
const words = (text: string | undefined): string[] => text?.toLowerCase().match(/\p{L}+/gu) ?? [];

/** The season in a term's name ("Spring 2027"), else in its code ("SP27"); null when there is none ("Term 2"). */
export function seasonOf(term: Pick<Term, 'code'> & { name?: string }): Season | null {
  for (const w of words(term.name)) {
    const found = w.length > 1 && SEASONS.find(s => spelled(w, s));
    if (found) return found;
  }
  for (const w of words(term.code)) {
    const found = SEASONS.find(s => spelled(w, s));
    if (found) return found;
  }
  return null;
}

/** The word stands for this season, in whatever spelling. */
export function meansSeason(word: string, season: Season): boolean {
  const w = word.toLowerCase();
  const also = ALSO[season];
  return spelled(w, season) || (!!also && spelled(w, also));
}

/** Another season written the way this word is: SPRING → SUMMER, Sprg → Sumr, sp → su. */
export function seasonLike(word: string, season: Season): string {
  const lengths = SPELLINGS[season];
  // "Fall" is a whole word although it has only four letters.
  const whole = SEASONS.includes(word.toLowerCase() as Season);
  const out = whole ? season : lengths[Math.min([...word].length, lengths.length) - 1][0];
  if (word === word.toUpperCase()) return out.toUpperCase();
  return word === word.toLowerCase() ? out : out[0].toUpperCase() + out.slice(1);
}
