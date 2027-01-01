/** Confirmation letters as one PDF, each person beginning on a new sheet. */
import { confirmationFacts, type MailRecords } from '../../../core/mail/facts';
import { confirmationLetter } from '../../../core/mail/letter';
import type { Enrollment, ISODate, Payment, Person, Registration } from '../../../core/model';
import type { Page } from '../../../core/page/types';
import { personName } from '../../../core/people';
import { loadTypefaces, measure } from '../../../files/typefaces';

export interface LetterOf { registration: Registration; person: Person }

/** `bothSides`: an empty page after an odd number of pages, so that two people never share a sheet. */
export async function lettersPdf(
  list: readonly LetterOf[], all: { enrollments: readonly Enrollment[]; payments: readonly Payment[] | null }, records: MailRecords, date: ISODate, bothSides = false,
): Promise<{ bytes: Uint8Array; letters: Registration[] }> {
  const [{ pagesToPdf }] = await Promise.all([import('../../../files/pagePdf'), loadTypefaces(['serif'])]);
  const pages: Page[] = [];
  const outline: { title: string; page: number }[] = [];
  const letters: Registration[] = [];
  for (const { registration, person } of list) {
    const facts = confirmationFacts(registration, person, all.enrollments, all.payments, records);
    if (!facts) continue;
    if (bothSides && pages.length % 2) pages.push({ w: pages[0].w, h: pages[0].h, marks: [] });
    outline.push({ title: personName(person), page: pages.length });
    pages.push(...confirmationLetter({ facts, person, settings: records.settings, date }, measure));
    letters.push(registration);
  }
  return { bytes: pagesToPdf(pages, new Map(), { title: 'Confirmation letters', author: records.settings.org.name, outline }), letters };
}
