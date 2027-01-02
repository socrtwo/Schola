/**
 * Pieces shared by the two public pages (#/ and #/register): the page frame,
 * loading the catalog from usePublicApi(), the "my registration" basket kept
 * for this browser tab, and the message shown when online registration is
 * not available.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Phone, Printer } from 'lucide-react';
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

/** The school's details as the public sees them; null until they are there (or cannot be loaded). */
export function usePublicOrg(): OrgProfile | null {
  const api = usePublicApi();
  const [org, setOrg] = useState<OrgProfile | null>(null);
  useEffect(() => {
    let live = true;
    api?.schoolInfo().then(i => { if (live) setOrg(i.org); }, () => { /* the page says the rest without it */ });
    return () => { live = false; };
  }, [api]);
  return org;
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
  const look = 'inline-flex items-center gap-2 px-3 sm:px-4 min-h-[44px] rounded-xl bg-white text-[var(--site-deep)] font-semibold border border-[var(--site-line)] text-base sm:text-lg';
  const inner = <><Phone className="w-5 h-5 shrink-0" aria-hidden="true" /><span>Need help? Call <span className="whitespace-nowrap">{number}</span></span></>;
  return href ? <a href={href} className={`${look} hover:bg-[var(--site-tint)]`}>{inner}</a> : <p className={look}>{inner}</p>;
}

/**
 * Content frame for the public pages. The shell (src/app/PublicLayout.tsx)
 * already draws the header with the school name, the skip link, the staff
 * sign-in link and the footer, so this only sets the width and offers the
 * school's help line.
 */
export function PublicLayout({ org, children, wide = false }: { org: OrgProfile | null; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`${wide ? '' : 'max-w-3xl mx-auto'} text-lg`}>
      {org?.phone && (
        <div className="mb-4 flex justify-end print:hidden">
          <HelpPhone phone={org.phone} />
        </div>
      )}
      {children}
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
