/**
 * Dashboard (#/admin/dashboard): the current term at a glance. Each tile is
 * shown only to people allowed to see its figures; with no data yet, a
 * getting-started checklist takes the place of the figures.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { useAuth, usePermission, useQuery, useSettings } from '../../core/react';
import { localISODate } from '../../core/text';
import { Notice, PageHeader, Stat } from '../../ui';
import { GettingStarted } from './dashboard/GettingStarted';
import { NeedsAttention } from './dashboard/NeedsAttention';
import { GoLink, MoneyTile, RegistrationsTile, SeatsTiles, WeekTile } from './dashboard/Tiles';
import { defaultTermId, seesOnlyOwnOfferings, visibleOfferings } from './offerings/shared';

export default function Dashboard() {
  const { user } = useAuth();
  const canRegistrations = usePermission('registrations.view');
  const canPayments = usePermission('payments.view');
  const canSetup = usePermission('settings.manage');
  const settingsQ = useSettings();
  const termsQ = useQuery('terms');
  const offeringsQ = useQuery('offerings');
  const settings = settingsQ.data;
  const today = localISODate();

  const terms = termsQ.data;
  const termId = defaultTermId(settings, terms);
  const term = terms.find(t => t.id === termId) ?? null;
  const isCurrent = !!term && settings?.currentTermId === term.id;
  const mine = useMemo(() => visibleOfferings(offeringsQ.data, user), [offeringsQ.data, user]);
  const inTerm = useMemo(
    () => mine.filter(o => o.status !== 'archived' && (!term || o.termId === term.id)),
    [mine, term],
  );
  const published = inTerm.filter(o => o.status === 'published').length;
  const drafts = inTerm.filter(o => o.status === 'draft').length;

  const loading = settingsQ.loading || termsQ.loading || offeringsQ.loading;
  const loadError = settingsQ.error ?? termsQ.error ?? offeringsQ.error;
  const setupDone = !!settings?.setupCompletedAt;
  const empty = !loading && !loadError && terms.length === 0 && offeringsQ.data.length === 0;

  const description = loading ? 'Loading…'
    : term ? `${isCurrent ? 'Current term' : 'Showing'}: ${term.name}.`
    : 'No term has been set up, so figures cover all offerings.';

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard" description={description} />
      {loadError && <Notice tone="danger" title="Some figures could not be loaded.">{loadError}</Notice>}
      {!settingsQ.loading && !setupDone && !empty && (
        <Notice tone="warning" title="Setup has not been finished.">
          Some choices (registration rules, terms) are still the defaults.{' '}
          {canSetup
            ? <Link to="/setup" className="underline font-semibold">Finish the setup</Link>
            : 'Ask an administrator to finish the setup.'}
        </Notice>
      )}
      {!loading && term && !isCurrent && terms.length > 0 && (
        <Notice>No current term is chosen, so the newest term is shown. The current term is chosen on <Link to="/admin/terms" className="underline font-semibold">Terms &amp; numbering</Link>.</Notice>
      )}
      {seesOnlyOwnOfferings(user) && <Notice>You are seeing only the offerings you present.</Notice>}

      {loading ? (
        <p role="status" className="text-base">Loading the figures…</p>
      ) : empty ? (
        <GettingStarted setupDone={setupDone} />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Stat
              label={term ? `Offerings in ${term.name}` : 'Offerings'}
              icon={<BookOpen className="w-6 h-6" />}
              value={published}
              hint={<><span className="block">published{drafts ? `, plus ${drafts} draft${drafts === 1 ? '' : 's'}` : ''}</span><GoLink to="/admin/offerings">See offerings</GoLink></>}
            />
            {canRegistrations && <RegistrationsTile termId={term?.id ?? null} />}
            {canRegistrations && <SeatsTiles offerings={inTerm} />}
            {canPayments && <MoneyTile termId={term?.id ?? null} />}
            <WeekTile offerings={mine} today={today} weekStartsOn={settings?.weekStartsOn ?? 0} />
          </div>
          <NeedsAttention />
        </>
      )}
    </div>
  );
}
