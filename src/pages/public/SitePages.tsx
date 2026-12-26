/** The website's own pages. What they say comes from the Website, Awards and Hosts & venues screens. */
import type { ReactNode } from 'react';
import { ExternalLink, MapPin, PlayCircle } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { hasHome, homePage, siteMenu, usePublicSite } from '../../app/publicSite';
import { NotFound, PageLoading } from '../../app/ShellPages';
import type { AwardsProgram, ISODate } from '../../core/model';
import { formatCents } from '../../core/money';
import { formatShortDate } from '../../core/schedule';
import { groupPositions, safeWebAddress, type PublicSite } from '../../core/site';
import { Notice } from '../../ui';
import { PolicyText } from '../shared/registration/PolicyText';
import { mailingAddress, payableTo } from '../shared/registration/text';
import PublicCatalog from './PublicCatalog';
import { usePublicOrg } from './publicShared';

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="max-w-3xl mx-auto text-lg space-y-6">
      <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900">{title}</h1>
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

const bigLink = 'btn-xl-secondary';

/** #/ — the school's own first page (picture, news, welcome text) if it has one, otherwise the list of offerings. */
export function Home() {
  const { status, site } = usePublicSite();
  if (status === 'loading') return <PageLoading />;
  if (!hasHome(site)) return <PublicCatalog />;
  const page = homePage(site);
  const { news, picture, donate } = site.home;
  const pictureUrl = picture && safeWebAddress(picture.url);
  return (
    <Page title={page?.title ?? 'Welcome'}>
      {news.length > 0 && (
        <section aria-label="News" className="bg-white rounded-2xl border-2 border-blue-800 px-5 py-4">
          <ul className="space-y-2 text-xl text-center">{news.map((n, i) => <li key={i} className="break-words">{n}</li>)}</ul>
        </section>
      )}
      {pictureUrl && <img src={pictureUrl} alt={picture.alt} className="w-full max-h-[28rem] object-cover rounded-2xl border border-gray-300" />}
      {page && <PolicyText body={page.body} page />}
      <nav aria-label="Where to go" className="flex flex-wrap gap-3">
        <Link to="/register" className="btn-xl-primary">Register online</Link>
        <Link to="/classes" className={bigLink}>See classes and events</Link>
        {donate && <Link to="/donate" className={bigLink}>{donate.label}</Link>}
        {siteMenu(site).map(m => (m.to === undefined
          ? <a key={`${m.href} ${m.label}`} href={m.href} target="_blank" rel="noopener noreferrer" className={bigLink}>{m.label}<ExternalLink className="w-4 h-4" aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span></a>
          : m.to === '/' ? null : <Link key={m.to} to={m.to} className={bigLink}>{m.label}</Link>))}
      </nav>
    </Page>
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
