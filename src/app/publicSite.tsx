/** The public website's own content (pages, officers, venues, recordings, classes called off), loaded once per visit. */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePublicApi } from '../core/react';
import { EMPTY_SITE, HOME_SLUG, safeWebAddress, type PublicSite } from '../core/site';

export interface PublicSiteState { status: 'loading' | 'ready' | 'error'; site: PublicSite }

const Context = createContext<PublicSiteState>({ status: 'ready', site: EMPTY_SITE });

/** `when`: the school is set up, so there is something to load. */
export function PublicSiteProvider({ when, children }: { when: boolean; children: ReactNode }) {
  const api = usePublicApi();
  const [state, setState] = useState<PublicSiteState>({ status: 'loading', site: EMPTY_SITE });
  useEffect(() => {
    if (!when) return;
    if (!api) { setState({ status: 'ready', site: EMPTY_SITE }); return; }
    let current = true;
    api.site().then(
      site => { if (current) setState({ status: 'ready', site }); },
      // The list of offerings and registration work without it, so they stay available.
      () => { if (current) setState(s => ({ ...s, status: 'error' })); },
    );
    return () => { current = false; };
  }, [api, when]);
  return <Context.Provider value={state}>{children}</Context.Provider>;
}

export const usePublicSite = (): PublicSiteState => useContext(Context);

/** Meetings called off, as calendar files want them: left out. */
export function useCalledOff(): ReadonlySet<string> {
  const { site } = usePublicSite();
  return useMemo(() => new Set(site.calledOff.map(c => `${c.offeringId}|${c.date}`)), [site]);
}

/** `to`: a page of this website; `href`: a document or another website. */
export type MenuLink = { label: string; to: string; href?: undefined } | { label: string; href: string; to?: undefined };

/** The website's menu besides the offerings, registration and signing in. */
export function siteMenu(site: PublicSite): MenuLink[] {
  return [
    ...(hasHome(site) ? [{ to: '/', label: 'Home' }] : []),
    ...site.pages.filter(p => p.inMenu && p.slug !== HOME_SLUG).map(p => ({ to: `/page/${p.slug}`, label: p.title })),
    ...(site.positions.length ? [{ to: '/who-we-are', label: 'Who we are' }] : []),
    ...(site.venues.length ? [{ to: '/directions', label: 'Directions' }] : []),
    ...(site.videos.length ? [{ to: '/recordings', label: 'Recordings' }] : []),
    ...(site.awards ? [{ to: '/awards', label: site.awards.name }] : []),
    ...site.home.links.flatMap(l => { const href = safeWebAddress(l.url); return href ? [{ href, label: l.label }] : []; }),
  ];
}

export const homePage = (site: PublicSite) => site.pages.find(p => p.slug === HOME_SLUG) ?? null;

/** The website has a first page of its own; otherwise it opens with the list of offerings. */
export const hasHome = (site: PublicSite) => !!homePage(site) || site.home.news.length > 0 || !!site.home.picture;
