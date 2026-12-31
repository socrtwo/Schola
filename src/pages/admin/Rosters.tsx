/**
 * Rosters and attendance (#/admin/rosters, permission rosters.view).
 *
 * Choose a term, an offering and a meeting date, then:
 *  - Class list: enrolled people with address, phone and email (only for
 *    people.viewContact; the email alone for people.viewEmail) and the custom
 *    columns marked for attendance sheets;
 *    the waitlist on its own; CSV download.
 *  - Attendance: tick who came, whether the meeting was held, walk-ins and
 *    notes (attendance.record); every meeting's totals so far.
 *  - Print sign-in sheets: large-type sheets, one offering and meeting per
 *    page, for one meeting, several, a whole offering or a whole term.
 *
 * Presenters (role scope 'own-offerings') see only offerings they present.
 */
import { useCallback, useMemo, useState } from 'react';
import { ClipboardCheck, ClipboardList, Printer, Users } from 'lucide-react';
import { defaultMeetingDate } from '../../core/attendance';
import type { ID, ISODate, Offering } from '../../core/model';
import { useAuth, useCanSeeEmail, usePermission, useQuery, useSettings } from '../../core/react';
import { describeSchedule, noMeetings, sessionDates } from '../../core/schedule';
import { localISODate } from '../../core/text';
import { ConfirmDialog, EmptyState, Notice, PageHeader, SelectField, TabPanel, Tabs, type TabDef } from '../../ui';
import { AttendanceForm, longDate } from './rosters/AttendanceForm';
import { ClassList } from './rosters/ClassList';
import { MeetingHistory } from './rosters/MeetingHistory';
import { isOrientation, isStringList, useDevicePreference } from './rosters/prefs';
import { PrintSheets } from './rosters/PrintSheets';
import { inScope, offeringScope } from './rosters/scope';
import { useRosters } from './rosters/useRosters';
import {
  byNumber, defaultTermKey, LoadError, offeringInTerm, offeringLabel, termName, TermSelect, TERM_NONE,
} from './reports/shared';

type Tab = 'list' | 'attendance' | 'print';
const NO_ATTENDANCE: never[] = [];

export default function Rosters() {
  const { user } = useAuth();
  const canView = usePermission('rosters.view');
  const canRecord = usePermission('attendance.record');
  const canViewContact = usePermission('people.viewContact');
  const canViewEmail = useCanSeeEmail();
  const settings = useSettings();
  const terms = useQuery('terms');
  const offerings = useQuery('offerings');
  const presenters = useQuery('presenters');
  const venues = useQuery('venues');
  const today = localISODate();

  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [offeringChoice, setOfferingChoice] = useState<ID | null>(null);
  const [dateChoice, setDateChoice] = useState<ISODate | null>(null);
  const [tab, setTab] = useState<Tab>('list');
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [extraColumns, setExtraColumns] = useDevicePreference<string[]>('rosters.extraColumns', [], isStringList);
  const [orientation, setOrientation] = useDevicePreference<'portrait' | 'landscape'>('rosters.orientation', 'landscape', isOrientation);

  const scope = offeringScope(user, 'rosters.view');
  const visible = useMemo(
    () => offerings.data.filter(o => o.status !== 'draft' && inScope(o, scope, user?.presenterId)),
    [offerings.data, scope, user?.presenterId],
  );
  const termKey = termChoice ?? defaultTermKey(terms.data, settings.data, today);
  const termOfferings = useMemo(() => visible.filter(o => offeringInTerm(o, termKey)).sort(byNumber), [visible, termKey]);
  const offering: Offering | null = termOfferings.find(o => o.id === offeringChoice) ?? termOfferings[0] ?? null;

  const sessions = useQuery('sessions', { where: { offeringId: offering?.id ?? '' } });
  const attendance = useQuery('attendance', { where: { offeringId: offering?.id ?? '' } });
  const scheduled = useMemo(() => (offering ? sessionDates(offering.schedule) : []), [offering]);
  const recordedDates = useMemo(
    () => [...sessions.data.map(s => s.date), ...attendance.data.map(a => a.date)],
    [sessions.data, attendance.data],
  );
  const allDates = useMemo(() => [...new Set([...scheduled, ...recordedDates])].sort(), [scheduled, recordedDates]);
  const date = dateChoice && allDates.includes(dateChoice) ? dateChoice : defaultMeetingDate(scheduled, today);

  const markedPeople = useMemo(() => [...new Set(attendance.data.map(a => a.personId))], [attendance.data]);
  const offeringIds = useMemo(() => (offering ? [offering.id] : []), [offering]);
  const customFields = settings.data?.customFields;
  const rosterData = useRosters(offeringIds, { canViewContact, canViewEmail, customFields, extraPersonIds: markedPeople });
  const roster = offering ? rosterData.rosters.get(offering.id) : undefined;

  /** Changing what is open would throw away unsaved ticks: ask first. */
  const guard = useCallback((action: () => void) => {
    if (dirty) setPending(() => action);
    else action();
  }, [dirty]);

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Rosters and attendance" />
        <Notice tone="warning">Your account is not allowed to see class rosters. Ask an administrator if you need them.</Notice>
      </div>
    );
  }

  const loadError = settings.error ?? terms.error ?? offerings.error;
  const loading = settings.loading || terms.loading || offerings.loading;
  const tabs: TabDef<Tab>[] = [
    { id: 'list', label: 'Class list', icon: <Users className="w-5 h-5" aria-hidden="true" /> },
    { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="w-5 h-5" aria-hidden="true" /> },
    { id: 'print', label: 'Print sign-in sheets', icon: <Printer className="w-5 h-5" aria-hidden="true" /> },
  ];
  const showNone = offerings.data.some(o => o.termId === null) || terms.data.length === 0;
  const recorded = new Set(recordedDates);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rosters and attendance"
        description="Choose an offering to see who is enrolled, take attendance, or print sign-in sheets."
      />

      {loadError && <LoadError what="the offerings" error={loadError} />}
      {loading && !loadError && <p role="status" className="text-base text-gray-800">Loading offerings…</p>}

      {!loading && !loadError && visible.length === 0 && (
        scope === 'own' ? (
          <Notice tone="info" title="No offerings to show">
            {user?.presenterId
              ? 'You are not listed as the presenter of any offering yet. Rosters for the offerings you present will appear here.'
              : 'Your account is not linked to a presenter record, so no rosters can be shown. Ask an administrator to link it on the Users & roles screen.'}
          </Notice>
        ) : (
          <EmptyState icon={<ClipboardList className="w-10 h-10" />} title="No offerings yet">
            Rosters appear once offerings are published on the Offerings screen and people register for them.
          </EmptyState>
        )
      )}

      {!loading && !loadError && visible.length > 0 && (
        <>
          <div className="card grid gap-4 md:grid-cols-3 print:hidden">
            <TermSelect
              terms={terms.data}
              value={termKey}
              showNone={showNone}
              onChange={key => guard(() => { setTermChoice(key); setOfferingChoice(null); setDateChoice(null); setDirty(false); })}
            />
            <SelectField
              label="Offering"
              value={offering?.id ?? ''}
              onChange={e => { const v = e.target.value; guard(() => { setOfferingChoice(v); setDateChoice(null); setDirty(false); }); }}
              disabled={termOfferings.length === 0}
            >
              {termOfferings.length === 0 && <option value="">No offerings in this term</option>}
              {termOfferings.map(o => (
                <option key={o.id} value={o.id}>
                  {offeringLabel(o)}{o.status === 'cancelled' ? ' (cancelled)' : o.status === 'archived' ? ' (archived)' : ''}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Meeting date"
              value={date ?? ''}
              onChange={e => { const v = e.target.value; guard(() => { setDateChoice(v); setDirty(false); }); }}
              disabled={allDates.length === 0}
              help={allDates.length === 0 ? (offering && noMeetings(offering.schedule) ? 'No meetings' : 'Dates to be announced') : undefined}
            >
              {allDates.length === 0 && <option value="">{offering && noMeetings(offering.schedule) ? 'No meetings' : 'No dates yet'}</option>}
              {allDates.map(d => {
                const n = scheduled.indexOf(d) + 1;
                return (
                  <option key={d} value={d}>
                    {longDate(d)}
                    {n > 0 && scheduled.length > 1 ? ` — meeting ${n} of ${scheduled.length}` : ''}
                    {n === 0 ? ' — not in the schedule' : ''}
                    {recorded.has(d) ? ' — recorded' : ''}
                  </option>
                );
              })}
            </SelectField>
          </div>

          {!offering ? (
            <EmptyState title={`No offerings in ${termName(terms.data, termKey)}`}>
              {termKey === TERM_NONE ? 'Every offering belongs to a term. Choose a term above.' : 'Choose another term above.'}
            </EmptyState>
          ) : (
            <>
              <p className="text-base text-gray-800 print:hidden">{describeSchedule(offering.schedule)}</p>
              {offering.status === 'cancelled' && (
                <Notice tone="warning">This offering is cancelled. Its class list and attendance are kept for the record.</Notice>
              )}
              <Tabs tabs={tabs} value={tab} onChange={setTab} label="Roster views" idBase="rosters" />

              {rosterData.error && <LoadError what="the class list" error={rosterData.error} />}
              {!roster || rosterData.loading ? (
                <p role="status" className="text-base text-gray-800">Loading the class list…</p>
              ) : (
                <>
                  {tab === 'list' && (
                    <TabPanel idBase="rosters" id="list">
                      <ClassList offering={offering} roster={roster} extraColumns={extraColumns} />
                    </TabPanel>
                  )}
                  {/* Kept mounted while hidden, so ticks are not lost when looking at another tab. */}
                  <div hidden={tab !== 'attendance'}>
                    <TabPanel idBase="rosters" id="attendance">
                      <div className="space-y-6">
                        {!canRecord && (
                          <Notice tone="info">Your account can see attendance but not record it.</Notice>
                        )}
                        {canRecord && date && (
                          <AttendanceForm
                            key={`${offering.id}|${date}`}
                            offering={offering}
                            date={date}
                            roster={roster}
                            sessions={sessions.data}
                            attendance={attendance.data ?? NO_ATTENDANCE}
                            people={rosterData.people}
                            onDirtyChange={setDirty}
                          />
                        )}
                        {canRecord && !date && (
                          <Notice tone="info">{offering && noMeetings(offering.schedule) ? 'This offering has no meetings, so there is no attendance to take.' : 'This offering’s dates are to be announced, so attendance cannot be taken yet.'}</Notice>
                        )}
                        {(sessions.error || attendance.error) && (
                          <LoadError what="the attendance saved so far" error={(sessions.error ?? attendance.error)!} />
                        )}
                        <MeetingHistory
                          offering={offering}
                          sessions={sessions.data}
                          attendance={attendance.data}
                          openDate={date}
                          onOpen={canRecord ? d => guard(() => { setDateChoice(d); setDirty(false); }) : undefined}
                        />
                      </div>
                    </TabPanel>
                  </div>
                  {tab === 'print' && (
                    <TabPanel idBase="rosters" id="print">
                      <PrintSheets
                        orgName={settings.data?.org.name ?? ''}
                        termLabel={termName(terms.data, termKey)}
                        offering={offering}
                        date={date}
                        termOfferings={termOfferings}
                        presenters={presenters.data}
                        venues={venues.data}
                        customFields={customFields}
                        canViewContact={canViewContact}
                        orientation={orientation}
                        onOrientation={setOrientation}
                        extraColumns={extraColumns}
                        onExtraColumns={setExtraColumns}
                      />
                    </TabPanel>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}

      {pending && (
        <ConfirmDialog
          title="Leave without saving the attendance?"
          confirmLabel="Leave without saving"
          cancelLabel="Stay here"
          destructive
          onConfirm={() => { const go = pending; setPending(null); setDirty(false); go(); }}
          onCancel={() => setPending(null)}
        >
          <p>You have ticked attendance that is not saved yet. If you leave this meeting now, those ticks are lost.</p>
          <p>To keep them, choose “Stay here” and press “Save attendance”.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
