/**
 * Hosts & venues (#/admin/hosts-venues): who hosts offerings, and the rooms
 * they meet in. Two tabs; each is shown to people allowed to change it.
 */
import { useMemo, useState } from 'react';
import { Building2, MapPin, Plus } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import { DomainError } from '../../core/errors';
import type { Host, Venue } from '../../core/model';
import { useAuth, usePermission, useQuery, useStore } from '../../core/react';
import { formatPhone } from '../../core/text';
import { CheckboxField, ConfirmDialog, EmptyState, Notice, PageHeader, TabPanel, Tabs, useSave, type TabDef } from '../../ui';
import { HostForm, VenueForm } from './hosts/forms';

type Tab = 'hosts' | 'venues';

export default function HostsVenues() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const canHosts = usePermission('hosts.edit');
  const canVenues = usePermission('venues.edit');
  const hostsQ = useQuery('hosts');
  const venuesQ = useQuery('venues');
  const offeringsQ = useQuery('offerings');
  const tabs: TabDef<Tab>[] = [
    ...(canHosts ? [{ id: 'hosts' as const, label: 'Hosts', icon: <Building2 className="w-5 h-5" aria-hidden="true" /> }] : []),
    ...(canVenues ? [{ id: 'venues' as const, label: 'Venues', icon: <MapPin className="w-5 h-5" aria-hidden="true" /> }] : []),
  ];
  const [tab, setTab] = useState<Tab>(canHosts ? 'hosts' : 'venues');
  const [showInactive, setShowInactive] = useState(false);
  const [hostForm, setHostForm] = useState<{ host: Host | null } | null>(null);
  const [venueForm, setVenueForm] = useState<{ venue: Venue | null } | null>(null);
  const [deleting, setDeleting] = useState<{ kind: 'host'; record: Host } | { kind: 'venue'; record: Venue } | null>(null);

  const uses = useMemo(() => {
    const hosts = new Map<string, number>();
    const venues = new Map<string, number>();
    for (const o of offeringsQ.data) {
      if (o.hostId) hosts.set(o.hostId, (hosts.get(o.hostId) ?? 0) + 1);
      if (o.venueId) venues.set(o.venueId, (venues.get(o.venueId) ?? 0) + 1);
    }
    return { hosts, venues };
  }, [offeringsQ.data]);

  const hosts = hostsQ.data.filter(h => showInactive || h.active).sort((a, b) => a.name.localeCompare(b.name));
  const venues = venuesQ.data.filter(v => showInactive || v.active)
    .sort((a, b) => a.name.localeCompare(b.name) || (a.room ?? '').localeCompare(b.room ?? '', 'en', { numeric: true }));

  const remove = async () => {
    if (!deleting) return;
    const { kind, record } = deleting;
    const name = kind === 'venue' && record.room ? `${record.name}, ${(record as Venue).room}` : record.name;
    const out = await save(async () => {
      const used = (kind === 'host' ? uses.hosts : uses.venues).get(record.id) ?? 0;
      if (used) {
        throw new DomainError('in-use', `${name} cannot be deleted because ${used} offering${used === 1 ? ' uses' : 's use'} it. Untick “Active” instead.`);
      }
      const coll = kind === 'host' ? 'hosts' : 'venues';
      await store.collection(coll).remove(record.id, { expectedVersion: record.version });
      await recordAudit(store, user, { action: 'delete', collection: coll, recordId: record.id, summary: `Deleted ${kind} ${name}.` });
    }, `Deleted ${name}.`);
    if (out.ok) setDeleting(null);
  };

  if (tabs.length === 0) {
    return (
      <div className="space-y-5">
        <PageHeader title="Hosts and venues" />
        <Notice tone="warning">Your account is not allowed to manage hosts or venues. Ask an administrator if you need to.</Notice>
      </div>
    );
  }
  const active = tabs.some(t => t.id === tab) ? tab : tabs[0].id;
  const thClass = 'text-left text-base font-semibold text-gray-800 px-4 py-3';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Hosts and venues"
        description="Hosts are the organizations or people who host offerings. Venues are the rooms and places where offerings meet."
        actions={active === 'hosts'
          ? <button type="button" className="btn-primary" onClick={() => setHostForm({ host: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a host</button>
          : <button type="button" className="btn-primary" onClick={() => setVenueForm({ venue: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a venue</button>}
      />
      <Tabs tabs={tabs} value={active} onChange={setTab} label="Hosts and venues" idBase="hosts-venues" />
      <CheckboxField label="Show the ones no longer active" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />

      <TabPanel idBase="hosts-venues" id={active}>
        {active === 'hosts' ? (
          hostsQ.error ? <Notice tone="danger" title="The hosts could not be loaded.">{hostsQ.error}</Notice>
          : hostsQ.loading ? <p role="status" className="text-base">Loading hosts…</p>
          : hosts.length === 0 ? (
            <EmptyState icon={<Building2 className="w-10 h-10" />} title="No hosts yet."
              action={<button type="button" className="btn-primary" onClick={() => setHostForm({ host: null })}>Add a host</button>}>
              For example a library, a museum, or a member who hosts a trip.
            </EmptyState>
          ) : (
            <div className="card p-0 overflow-x-auto">
              <table className="min-w-full text-base">
                <caption className="sr-only">Hosts</caption>
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>{['Name', 'Contact', 'Offerings'].map(h => <th key={h} scope="col" className={thClass}>{h}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {hosts.map(h => (
                    <tr key={h.id} className="align-top">
                      <td className="px-4 py-3">
                        <span className="font-semibold">{h.name}</span>
                        <span className="block text-base text-gray-700">{h.kind === 'person' ? 'A person' : 'An organization'}{h.active ? '' : ' · no longer active'}</span>
                      </td>
                      <td className="px-4 py-3">
                        {[h.contactName, h.email, h.phone && formatPhone(h.phone)].filter(Boolean).map(x => <span key={x as string} className="block">{x}</span>)}
                        {!h.contactName && !h.email && !h.phone && '—'}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{uses.hosts.get(h.id) ?? 0}</td>
                      <td className="px-2 py-1">
                        <div className="flex flex-wrap gap-1 justify-end">
                          <button type="button" className="btn-ghost" onClick={() => setHostForm({ host: h })} aria-label={`Edit ${h.name}`}>Edit</button>
                          <button type="button" className="btn-ghost text-red-800" onClick={() => setDeleting({ kind: 'host', record: h })} aria-label={`Delete ${h.name}`}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          venuesQ.error ? <Notice tone="danger" title="The venues could not be loaded.">{venuesQ.error}</Notice>
          : venuesQ.loading ? <p role="status" className="text-base">Loading venues…</p>
          : venues.length === 0 ? (
            <EmptyState icon={<MapPin className="w-10 h-10" />} title="No venues yet."
              action={<button type="button" className="btn-primary" onClick={() => setVenueForm({ venue: null })}>Add a venue</button>}>
              Add each room you use; Schola then warns you when two offerings are booked into the same room at the same time.
            </EmptyState>
          ) : (
            <div className="card p-0 overflow-x-auto">
              <table className="min-w-full text-base">
                <caption className="sr-only">Venues</caption>
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>{['Venue', 'Address', 'Holds', 'Offerings'].map(h => <th key={h} scope="col" className={thClass}>{h}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {venues.map(v => {
                    const name = v.room ? `${v.name}, ${v.room}` : v.name;
                    return (
                      <tr key={v.id} className="align-top">
                        <td className="px-4 py-3">
                          <span className="font-semibold">{name}</span>
                          {!v.active && <span className="block text-base text-gray-700">No longer active</span>}
                          {v.accessibilityNotes && <span className="block text-base text-gray-700">Accessibility: {v.accessibilityNotes}</span>}
                        </td>
                        <td className="px-4 py-3">{[v.street, [v.city, v.state].filter(Boolean).join(', '), v.zip].filter(Boolean).join(' ') || '—'}</td>
                        <td className="px-4 py-3 tabular-nums">{v.capacity ?? '—'}</td>
                        <td className="px-4 py-3 tabular-nums">{uses.venues.get(v.id) ?? 0}</td>
                        <td className="px-2 py-1">
                          <div className="flex flex-wrap gap-1 justify-end">
                            <button type="button" className="btn-ghost" onClick={() => setVenueForm({ venue: v })} aria-label={`Edit ${name}`}>Edit</button>
                            <button type="button" className="btn-ghost text-red-800" onClick={() => setDeleting({ kind: 'venue', record: v })} aria-label={`Delete ${name}`}>Delete</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </TabPanel>

      {hostForm && <HostForm host={hostForm.host} onClose={() => setHostForm(null)} />}
      {venueForm && <VenueForm venue={venueForm.venue} onClose={() => setVenueForm(null)} />}
      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.record.name}?`} confirmLabel="Yes, delete" cancelLabel="Keep it" destructive
          onConfirm={remove} onCancel={() => setDeleting(null)}>
          <p>It is removed for good. If an offering uses it, it cannot be deleted; untick “Active” instead.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
