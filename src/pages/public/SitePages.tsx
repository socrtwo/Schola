/** The website's own pages. What they say comes from the Website, Awards and Hosts & venues screens. */
import type { ReactNode } from 'react';
import { CalendarClock, CheckCircle2, ExternalLink, FileText, GraduationCap, HeartHandshake, Info, MapPin, Megaphone, PlayCircle, Users } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { hasHome, homePage, siteMenu, useCalledOff, usePublicSite } from '../../app/publicSite';
import { NotFound, PageLoading } from '../../app/ShellPages';
import type { AwardsProgram, ISODate } from '../../core/model';
import { formatCents } from '../../core/money';
import type { PublicOffering, PublicSchoolInfo } from '../../core/publicRegistration';
import { formatShortDate, formatTime } from '../../core/schedule';
import { groupPositions, safeWebAddress, type PublicSite } from '../../core/site';
import { localISODate } from '../../core/text';
import { Notice } from '../../ui';
import { PolicyText } from '../shared/registration/PolicyText';
import { mailingAddress, payableTo } from '../shared/registration/text';
import PublicCatalog from './PublicCatalog';
import { Artwork, comingUp, CoverPicture, DateLeaf, kindTone, registrationNote, startOf } from './look';
import { usePublicCatalog, usePublicOrg } from './publicShared';

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="max-w-3xl mx-auto text-lg space-y-6">
      <h1 className="text-3xl sm:text-5xl font-bold border-b-4 site-underline pb-2 w-fit">{title}</h1>
      {children}
    </article>
  );
}

/** Waits for the content; shows the page, "not found", or that it could not be loaded. */
function WithSite({ children }: { children: (site: PublicSite) => ReactNode }) {
  const { status, site } = usePublicSite();
  if (status === 'loading') return <PageLoading />;
  if (status === 'error') return <Notice tone="danger" title="This page could not be loaded right now">Check the internet connection, then open the page again.</Notice>;
  return <>{children(site) ?? <NotFound />}</>;
}

/** The sign beside a link on the first page. */
const SIGNS: Record<string, typeof Info> = { '/page/about': Info, '/who-we-are': Users, '/directions': MapPin, '/recordings': PlayCircle, '/awards': GraduationCap, '/donate': HeartHandshake };
const tile = 'flex items-center gap-3 min-h-[4.5rem] rounded-2xl border border-[var(--site-line)] bg-white px-4 py-3 text-lg font-semibold text-gray-900 shadow-sm ' +
  'hover:border-[var(--site-main)] hover:bg-[var(--site-tint)] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300';

/** #/ — the school's own first page (registration, what is next, news, welcome text) if it has one, otherwise the list of offerings. */
export function Home() {
  const { status, site } = usePublicSite();
  if (status === 'loading') return <PageLoading />;
  if (!hasHome(site)) return <PublicCatalog />;
  return <Welcome site={site} />;
}

function Welcome({ site }: { site: PublicSite }) {
  const { state } = usePublicCatalog();
  const calledOff = useCalledOff();
  const page = homePage(site);
  const { news, picture, donate } = site.home;
  const ready = state.status === 'ready' ? state : null;
  const note = ready && registrationNote(ready.info, ready.offerings);
  const next = ready ? comingUp(ready.offerings, ready.info.currentTermId, localISODate(), calledOff, picture ? 6 : 3) : [];
  return (
    <div className="text-lg space-y-10 sm:space-y-14">
      <section aria-labelledby="welcome-h" className="site-hero on-dark -mx-4 -mt-5 sm:-mt-8 xl:mx-0 xl:mt-0 xl:rounded-3xl text-white grid lg:grid-cols-2">
        <div className="px-5 pt-8 pb-2 sm:p-12 flex flex-col justify-center gap-5">
          <h1 id="welcome-h" className="text-4xl sm:text-6xl font-bold leading-[1.08] text-balance">{page?.title ?? 'Welcome'}</h1>
          {site.home.tagline && <p className="text-xl sm:text-2xl text-[var(--site-accent-2)]">{site.home.tagline}</p>}
          {note && (
            <p className="flex items-start gap-2 text-xl font-semibold">
              {note.state === 'open' ? <CheckCircle2 className="w-6 h-6 mt-0.5 shrink-0 text-[var(--site-accent)]" aria-hidden="true" /> : <CalendarClock className="w-6 h-6 mt-0.5 shrink-0 text-[var(--site-accent)]" aria-hidden="true" />}
              {note.text}
            </p>
          )}
          <p className="flex flex-col sm:flex-row flex-wrap gap-3 pt-1">
            {/* The cover has been seen here, so registration begins at once. */}
            <Link to="/register" state={picture ? { begin: true } : undefined} className="btn-accent">Register online</Link>
            <Link to="/classes" className="inline-flex items-center justify-center min-h-[3.5rem] px-7 rounded-xl text-xl font-bold border-2 border-white text-white hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-white">See classes and events</Link>
          </p>
        </div>
        {picture
          ? <div className="px-8 py-8 sm:p-10 flex items-center justify-center"><CoverPicture picture={picture} className="lg:rotate-2" /></div>
          : ready && next.length > 0 && <div className="px-5 pb-8 pt-4 sm:p-10 flex flex-col justify-center"><NextList next={next} info={ready.info} /></div>}
      </section>

      <div className={news.length > 0 && page ? 'grid gap-8 lg:grid-cols-2 items-start' : ''}>
        {news.length > 0 && (
          <section aria-labelledby="news-h" className="bg-white rounded-2xl border-l-8 border-[var(--site-main)] shadow-md ring-1 ring-gray-200 p-5 sm:p-6">
            <h2 id="news-h" className="flex items-center gap-2 text-2xl font-bold"><Megaphone className="w-7 h-7 text-[var(--site-main)]" aria-hidden="true" />News</h2>
            <ul className="mt-2 divide-y divide-gray-200">{news.map((n, i) => <li key={i} className="py-3 break-words">{n}</li>)}</ul>
          </section>
        )}
        {page && <section aria-label="About the school" className="max-w-3xl"><PolicyText body={page.body} page /></section>}
      </div>

      {picture && ready && next.length > 0 && (
        <div>
          <NextList next={next} info={ready.info} big />
          <p className="mt-5"><Link to="/classes" className="btn-xl-secondary">All classes and events</Link></p>
        </div>
      )}

      <section aria-labelledby="more-h">
        <h2 id="more-h" className="text-3xl font-bold border-b-4 site-underline w-fit pr-4">More about the school</h2>
        <nav aria-labelledby="more-h" className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {donate && <Link to="/donate" className={tile}><HeartHandshake className="w-7 h-7 shrink-0 text-[var(--site-main)]" aria-hidden="true" />{donate.label}</Link>}
          {siteMenu(site).map(m => {
            if (m.to === undefined) {
              return <a key={`${m.href} ${m.label}`} href={m.href} target="_blank" rel="noopener noreferrer" className={tile}><ExternalLink className="w-7 h-7 shrink-0 text-[var(--site-main)]" aria-hidden="true" />{m.label}<span className="sr-only">(opens in a new tab)</span></a>;
            }
            if (m.to === '/') return null;
            const Sign = SIGNS[m.to] ?? FileText;
            return <Link key={m.to} to={m.to} className={tile}><Sign className="w-7 h-7 shrink-0 text-[var(--site-main)]" aria-hidden="true" />{m.label}</Link>;
          })}
        </nav>
      </section>
    </div>
  );
}

/** The next meetings, each leading to its details; `big`: with their pictures. */
function NextList({ next, info, big = false }: { next: { o: PublicOffering; date: ISODate }[]; info: PublicSchoolInfo; big?: boolean }) {
  return (
    <section aria-labelledby="next-h">
      <h2 id="next-h" className={`font-bold ${big ? 'text-3xl border-b-4 site-underline w-fit pr-4' : 'text-2xl'}`}>Coming up</h2>
      <ul className={big ? 'mt-5 grid gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))]' : 'mt-3 grid gap-3'}>
        {next.map(({ o, date }) => {
          const tone = kindTone(info.offeringKinds, o.kind);
          const when = [formatShortDate(date), startOf(o) && formatTime(startOf(o)), o.venueName].filter(Boolean).join(' · ');
          return (
            <li key={o.id}>
              <Link to={`/classes?show=${encodeURIComponent(o.id)}`} className={`group h-full rounded-2xl overflow-hidden bg-white text-gray-900 shadow-md ring-1 ring-gray-300 hover:ring-2 hover:ring-[var(--site-main)] focus:outline-none focus-visible:ring-4 focus-visible:ring-[var(--site-accent)] ${big ? 'block' : 'flex gap-4 p-3'}`}>
                {big && <span className="relative block"><Artwork o={o} className="w-full h-48" /><span className="absolute -bottom-5 right-4"><DateLeaf date={date} tone={tone} small /></span></span>}
                {!big && <DateLeaf date={date} tone={tone} small />}
                <span className={`block min-w-0 ${big ? 'p-4 pt-5' : 'self-center'}`}>
                  {big && <span className="block pr-20 text-base text-gray-700">{info.offeringKinds.find(k => k.key === o.kind)?.label ?? ''}</span>}
                  <span className={`site-name block font-bold leading-snug group-hover:underline underline-offset-4 ${big ? 'text-xl' : 'text-lg'}`}>{o.title}</span>
                  <span className="block mt-1 text-base text-gray-800">{when}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** #/donate — how to give: the school's own words, its payment page if it has one, and by check. */
export function Donate() {
  const org = usePublicOrg();
  return (
    <WithSite>
      {({ home: { donate } }) => {
        if (!donate) return null;
        const url = safeWebAddress(donate.url ?? undefined);
        const payee = org ? payableTo(org) : '';
        const address = org ? mailingAddress(org) : '';
        return (
          <Page title={donate.label}>
            {donate.body && <PolicyText body={donate.body} page />}
            {url && (
              <p>
                <a href={url} target="_blank" rel="noopener noreferrer" className="btn-xl-primary">Give online<ExternalLink className="w-5 h-5" aria-hidden="true" /><span className="sr-only">(opens another website)</span></a>
              </p>
            )}
            {payee && (
              <section aria-labelledby="donate-check" className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-1">
                <h2 id="donate-check" className="text-xl font-bold">By check</h2>
                <p>Make it payable to “{payee}” and write “Donation” on the memo line.</p>
                {address && <p>Mail it to: {address}.</p>}
              </section>
            )}
          </Page>
        );
      }}
    </WithSite>
  );
}

export function OnePage() {
  const { slug } = useParams();
  return (
    <WithSite>
      {site => { const p = site.pages.find(x => x.slug === slug); return p ? <Page title={p.title}><PolicyText body={p.body} page /></Page> : null; }}
    </WithSite>
  );
}

export function WhoWeAre() {
  return (
    <WithSite>
      {site => site.positions.length > 0 && (
        <Page title="Who we are">
          {groupPositions(site.positions).map((g, n) => (
            <section key={g.group} aria-labelledby={`group-${n}`} className="space-y-4">
              <h2 id={`group-${n}`} className="text-2xl font-bold text-gray-900">{g.group}</h2>
              {g.positions.map((p, i) => (
                <div key={i} className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-2">
                  <h3 className="text-xl font-bold">{p.title}</h3>
                  {(p.holder || p.email) && (
                    <p>{p.holder}{p.holder && p.email ? ', ' : ''}{p.email && <a className="text-blue-800 underline font-semibold break-all" href={`mailto:${p.email}`}>{p.email}</a>}</p>
                  )}
                  {p.duties && <PolicyText body={p.duties} page />}
                </div>
              ))}
            </section>
          ))}
        </Page>
      )}
    </WithSite>
  );
}

export function Directions() {
  return (
    <WithSite>
      {site => site.venues.length > 0 && (
        <Page title="Directions">
          {site.venues.map(v => (
            <section key={v.name} className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-2">
              <h2 className="text-xl font-bold">{v.name}</h2>
              {v.address && (
                <p>
                  {v.address}<br />
                  <a className="inline-flex items-center gap-2 min-h-[44px] text-blue-800 underline font-semibold" target="_blank" rel="noopener noreferrer"
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address)}`}>
                    <MapPin className="w-5 h-5" aria-hidden="true" />Show on a map<span className="sr-only">: {v.name}</span>
                  </a>
                </p>
              )}
              {v.directions && <PolicyText body={v.directions} page />}
              {v.accessibilityNotes && <p><strong>Access:</strong> {v.accessibilityNotes}</p>}
            </section>
          ))}
        </Page>
      )}
    </WithSite>
  );
}

export function Recordings() {
  return (
    <WithSite>
      {site => {
        if (!site.videos.length) return null;
        const groups = new Map<string, typeof site.videos>();
        for (const v of site.videos) {
          const when = v.termName ?? (v.recordedOn ? v.recordedOn.slice(0, 4) : 'Earlier');
          groups.set(when, [...(groups.get(when) ?? []), v]);
        }
        return (
          <Page title="Recordings">
            {[...groups].map(([when, videos]) => (
              <section key={when} className="space-y-3">
                <h2 className="text-2xl font-bold">{when}</h2>
                <ul className="space-y-3">
                  {videos.map(v => {
                    const url = safeWebAddress(v.url);
                    return (
                      <li key={v.id} className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-1">
                        <h3 className="text-xl font-bold">{v.title}</h3>
                        <p>{[v.presenterName, v.recordedOn && formatShortDate(v.recordedOn)].filter(Boolean).join(', ')}</p>
                        {v.description && <p>{v.description}</p>}
                        {url && (
                          <a className="inline-flex items-center gap-2 min-h-[44px] text-blue-800 underline font-semibold" href={url} target="_blank" rel="noopener noreferrer">
                            <PlayCircle className="w-6 h-6" aria-hidden="true" />Watch<span className="sr-only"> {v.title}</span> <ExternalLink className="w-4 h-4" aria-hidden="true" /><span className="sr-only">(opens another website)</span>
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </Page>
        );
      }}
    </WithSite>
  );
}

const AWARD_DATES: [keyof AwardsProgram, string][] = [
  ['campaignFrom', 'Fundraising starts'], ['campaignTo', 'Fundraising ends'], ['applicationsClose', 'Applications are due'], ['selectionOn', 'The committee chooses'], ['ceremonyOn', 'Awards are presented'],
];

export function AwardsPage() {
  return (
    <WithSite>
      {({ awards: a }) => a && (
        <Page title={a.name}>
          {a.amountCents !== null && <p>The usual award is {formatCents(a.amountCents)}.</p>}
          {a.qualifications && <PolicyText body={a.qualifications} page />}
          {AWARD_DATES.some(([k]) => a[k]) && (
            <dl className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 grid sm:grid-cols-[auto_1fr] gap-x-6 gap-y-1">
              {AWARD_DATES.filter(([k]) => a[k]).map(([k, label]) => (
                <div key={k} className="contents"><dt className="font-bold">{label}</dt><dd>{formatShortDate(a[k] as ISODate)}</dd></div>
              ))}
            </dl>
          )}
        </Page>
      )}
    </WithSite>
  );
}
