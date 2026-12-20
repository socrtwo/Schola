/**
 * Pieces shared by the two public pages (#/ and #/register): the page frame,
 * loading the catalog from usePublicApi(), the "my registration" basket kept
 * for this browser tab, and the message shown when online registration is
 * not available.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, Phone, Printer } from 'lucide-react';
import type { OrgProfile } from '../../core/model';
import type { PublicOffering, PublicSchoolInfo } from '../../core/publicRegistration';
import { usePublicApi, useSettings } from '../../core/react';
import { contactSentence, mailingAddress } from '../shared/registration/text';

// ── Basket ──────────────────────────────────────────────────────────────────

const BASKET_KEY = 'schola:registration-basket';

export function readBasket(): string[] {
  try {
    const raw = globalThis.sessionStorage?.getItem(BASKET_KEY);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeBasket(ids: string[]): void {
  try {
    if (ids.length) globalThis.sessionStorage?.setItem(BASKET_KEY, JSON.stringify(ids));
    else globalThis.sessionStorage?.removeItem(BASKET_KEY);
  } catch {
    // Private browsing may refuse; the choice still works on this page.
  }
}

/** The offerings chosen so far, kept for this browser tab only (sessionStorage). */
export function useBasket() {
  const [ids, setIds] = useState<string[]>(readBasket);
  const update = useCallback((next: string[]) => {
    const unique = [...new Set(next)];
    writeBasket(unique);
    setIds(unique);
  }, []);
  return {
    ids,
    has: (id: string) => ids.includes(id),
    toggle: (id: string) => update(ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]),
    set: update,
    clear: () => update([]),
  };
}

// ── Loading ─────────────────────────────────────────────────────────────────

export type CatalogState =
  | { status: 'unavailable' }
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; info: PublicSchoolInfo; offerings: PublicOffering[] };

/** School details and offerings from the public API, with a way to load them again. */
export function usePublicCatalog(): { state: CatalogState; reload: () => void } {
  const api = usePublicApi();
  const [state, setState] = useState<CatalogState>(api ? { status: 'loading' } : { status: 'unavailable' });
  const seq = useRef(0);
  const reload = useCallback(() => {
    if (!api) { setState({ status: 'unavailable' }); return; }
    const mine = ++seq.current;
    setState(s => (s.status === 'ready' ? s : { status: 'loading' }));
    Promise.all([api.schoolInfo(), api.listOfferings()]).then(
      ([info, offerings]) => { if (mine === seq.current) setState({ status: 'ready', info, offerings }); },
      // A failed refresh keeps what is already on screen (e.g. a confirmation); only a first load shows the error.
      error => { if (mine === seq.current) setState(s => (s.status === 'ready' ? s : { status: 'error', error })); },
    );
  }, [api]);
  useEffect(() => { reload(); }, [reload]);
  return { state, reload };
}

/**
 * The school's details from the store, for the fallback message when the
 * public API is missing or fails. Returns null where the store cannot be read.
 */
export function useFallbackOrg(): OrgProfile | null {
  const { data } = useSettings();
  return data?.org ?? null;
}

// ── Frame ───────────────────────────────────────────────────────────────────

function telHref(phone: string): string | null {
  const dialable = phone.replace(/[^\d+]/g, '');
  return dialable.replace(/\D/g, '').length >= 7 ? `tel:${dialable}` : null;
}

export function HelpPhone({ phone }: { phone?: string }) {
  const number = (phone ?? '').trim();
  if (!number) return null;
  const href = telHref(number);
  const look = 'inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-blue-50 text-blue-900 font-semibold border-2 border-blue-200 text-lg';
  const inner = <><Phone className="w-5 h-5 shrink-0" aria-hidden="true" /><span>Need help? Call {number}</span></>;
  return href ? <a href={href} className={`${look} hover:bg-blue-100`}>{inner}</a> : <p className={look}>{inner}</p>;
}

export function PublicLayout({ org, children, wide = false }: { org: OrgProfile | null; children: ReactNode; wide?: boolean }) {
  const name = org?.name?.trim();
  const width = wide ? 'max-w-6xl' : 'max-w-3xl';
  return (
    <div className="min-h-full flex flex-col bg-gray-50 text-lg">
      <a href="#public-main" className="skip-link" onClick={e => { e.preventDefault(); document.getElementById('public-main')?.focus(); }}>
        Skip to the main content
      </a>
      <header className="bg-white border-b-2 border-gray-200 print:hidden">
        <div className={`${width} mx-auto flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4`}>
          <Link to="/" className="flex items-center gap-3 min-w-0 min-h-[44px] rounded-lg">
            <span className="w-11 h-11 bg-schola-navy rounded-xl flex items-center justify-center shrink-0" aria-hidden="true">
              <GraduationCap className="w-6 h-6 text-white" />
            </span>
            <span className="min-w-0">
              <span className="block text-xl font-bold text-gray-900 leading-tight break-words">{name || 'Classes and events'}</span>
              {org?.tagline && <span className="block text-base text-gray-700 leading-tight">{org.tagline}</span>}
            </span>
          </Link>
          <HelpPhone phone={org?.phone} />
        </div>
      </header>
      <main id="public-main" tabIndex={-1} className={`flex-1 w-full ${width} mx-auto px-4 sm:px-6 py-6 outline-none`}>
        {children}
      </main>
      <footer className="border-t-2 border-gray-200 bg-white print:hidden">
        <div className={`${width} mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-base text-gray-700`}>
          <p>{[name, org?.website].filter(Boolean).join(' · ')}</p>
          <Link to="/signin" className="inline-flex items-center min-h-[44px] font-semibold text-blue-800 underline underline-offset-2">
            Staff sign-in
          </Link>
        </div>
      </footer>
    </div>
  );
}

/** Shown when this copy of Schola offers no online registration, or loading failed. */
export function Unavailable({ org, reason, onRetry, onPrintForm }: {
  org: OrgProfile | null;
  reason: 'none' | 'failed' | 'off';
  onRetry?: () => void;
  onPrintForm?: () => void;
}) {
  const contact = contactSentence(org);
  const address = org ? mailingAddress(org) : '';
  const title = reason === 'failed' ? 'We could not load the list right now'
    : reason === 'off' ? 'Online registration is closed for now'
      : 'Online registration is not available here';
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6 sm:p-8 space-y-4" aria-labelledby="unavailable-h">
      <h1 id="unavailable-h" className="text-3xl font-extrabold text-gray-900">{title}</h1>
      {reason === 'failed' && <p>This is usually a passing problem with the connection. Please try again in a moment.</p>}
      <p>
        You can still register on paper{onPrintForm ? ': print the mail-in form, fill it in and send it with your check' : ' with a mail-in form, which the office can send you'}
        {address ? <>, to <strong>{address}</strong></> : ''}.
      </p>
      {contact && <p><strong>{contact}</strong> and we will be glad to help.</p>}
      {!contact && !address && <p>Please contact the school office for a paper registration form.</p>}
      <div className="flex flex-wrap gap-3">
        {onRetry && <button type="button" className="btn-xl-primary" onClick={onRetry}>Try again</button>}
        {onPrintForm && (
          <button type="button" className="btn-xl-secondary" onClick={onPrintForm}>
            <Printer className="w-5 h-5" aria-hidden="true" />Print a mail-in form
          </button>
        )}
      </div>
    </section>
  );
}

export function Loading({ what }: { what: string }) {
  return <p role="status" className="text-lg text-gray-800 py-10 text-center">Loading {what}…</p>;
}
