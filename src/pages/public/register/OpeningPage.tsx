/** The page registration opens with: the cover of the catalog, until when one can register, and how it goes. */
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, CheckCircle2, Phone } from 'lucide-react';
import type { PublicOffering, PublicSchoolInfo } from '../../../core/publicRegistration';
import type { PublicHome } from '../../../core/site';
import { CoverPicture, registrationNote } from '../look';

export function OpeningPage({ info, offerings, picture, onBegin }: {
  info: PublicSchoolInfo; offerings: readonly PublicOffering[]; picture: NonNullable<PublicHome['picture']>; onBegin: () => void;
}) {
  const note = registrationNote(info, offerings);
  const open = note?.state === 'open';
  const termName = offerings.find(o => o.termId === info.currentTermId)?.termName;
  const steps = info.directory
    ? ['Find your name', 'Tick what you would like to attend', 'Check the total and enroll']
    : ['Choose classes and events', 'Enter your details', 'Check and send'];
  const outline = 'inline-flex items-center justify-center min-h-[3.5rem] px-3 sm:px-6 rounded-xl text-lg text-center font-bold border-2 border-white text-white hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-white';
  return (
    <section aria-labelledby="opening-h" className="site-hero on-dark text-white text-lg -mx-4 -mt-5 sm:-mt-8 xl:mx-0 xl:mt-0 xl:rounded-3xl grid lg:grid-cols-2 items-center">
      <div className="px-8 pt-8 sm:p-10"><CoverPicture picture={picture} className="max-lg:max-h-[46vh]" /></div>
      <div className="min-w-0 px-5 py-8 sm:p-10 space-y-6 break-words">
        <h1 id="opening-h" className="text-4xl sm:text-5xl font-bold leading-tight text-balance">Register{termName ? ` for ${termName}` : ''}</h1>
        {note && (
          <p className="flex items-start gap-2 text-xl font-semibold">
            {open ? <CheckCircle2 className="w-6 h-6 mt-0.5 shrink-0 text-[var(--site-accent)]" aria-hidden="true" /> : <CalendarClock className="w-6 h-6 mt-0.5 shrink-0 text-[var(--site-accent)]" aria-hidden="true" />}
            {note.text}
          </p>
        )}
        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          <button type="button" className="btn-accent max-sm:!px-3" onClick={onBegin}>{open ? 'Begin registration' : 'Go to the registration form'}<ArrowRight className="w-6 h-6 shrink-0" aria-hidden="true" /></button>
          <Link to="/classes" className={outline}>Look at the classes first</Link>
        </div>
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-3">
              <span className="w-10 h-10 shrink-0 rounded-full bg-white/15 border-2 border-[var(--site-accent)] flex items-center justify-center font-bold" aria-hidden="true">{i + 1}</span>{s}
            </li>
          ))}
        </ol>
        {info.org.phone && <p className="flex items-center gap-2"><Phone className="w-5 h-5 shrink-0" aria-hidden="true" />Questions? Call {info.org.phone}</p>}
      </div>
    </section>
  );
}
