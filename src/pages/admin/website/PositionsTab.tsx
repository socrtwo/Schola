import { useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { newId } from '../../../core/ids';
import { moveItem, nextOrder, putItem, removeItem } from '../../../core/lists';
import type { Position, Settings } from '../../../core/model';
import { groupPositions, positions, STARTER_POSITIONS } from '../../../core/site';
import { isValidEmail } from '../../../core/text';
import { CheckboxField, ConfirmDialog, EmptyState, Notice, TextAreaField, TextField } from '../../../ui';
import { ItemForm } from '../../shared/forms/ItemForm';
import { ListActions } from '../../shared/forms/ListActions';
import { useSettingsSave } from '../../shared/forms/useSettingsSave';

export function PositionsTab({ settings }: { settings: Settings }) {
  const save = useSettingsSave();
  const list = positions(settings);
  const [editing, setEditing] = useState<{ item: Position; before: Position | null } | null>(null);
  const [removing, setRemoving] = useState<Position | null>(null);
  const missing = STARTER_POSITIONS.filter(s => !list.some(p => p.title.toLowerCase() === s.title.toLowerCase()));

  return (
    <div className="space-y-4">
      <p className="text-base text-gray-800">The school's officers and committees, who holds each office, and what the job is. Those you publish appear on the website under “Who we are”.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => setEditing({ item: { id: newId(), title: '', group: 'Officers', holder: '', email: '', duties: '', published: false, order: nextOrder(list) }, before: null })}>
          <Plus className="w-5 h-5" aria-hidden="true" />Add an office or committee
        </button>
        {missing.length > 0 && (
          <button type="button" className="btn-secondary" onClick={() => void save(
            s => { const have = positions(s); let order = nextOrder(have); return { positions: [...have, ...missing.map(m => ({ ...m, id: newId(), published: false, order: order++ }))] }; },
            `Added ${missing.length} usual offices and committees (not published).`, 'Added. Remove the ones you do not have, and fill in the others.')}>
            Add the {missing.length} usual ones{list.length ? ' you do not have yet' : ''}
          </button>
        )}
      </div>
      {list.length === 0 ? <EmptyState icon={<Users className="w-10 h-10" />} title="No offices or committees yet" /> : groupPositions(list).map(g => (
        <section key={g.group} aria-label={g.group} className="space-y-3">
          <h3 className="text-xl font-semibold">{g.group}</h3>
          <ol className="space-y-3">
            {g.positions.map(p => {
              const i = list.indexOf(p);
              return (
                <li key={p.id} className="card flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-lg font-semibold">{p.title}{p.holder ? <span className="font-normal">: {p.holder}</span> : ''}</p>
                    <p className="text-base text-gray-700">{p.published ? 'On the website' : 'Not on the website'}</p>
                  </div>
                  <ListActions name={p.title} first={i === 0} last={i === list.length - 1} onEdit={() => setEditing({ item: p, before: p })} onRemove={() => setRemoving(p)}
                    onMove={by => void save(s => ({ positions: moveItem(positions(s), p.id, by) }), `Moved “${p.title}” in the list of offices.`)} />
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {editing && (
        <ItemForm title={editing.before ? `Change ${editing.before.title}` : 'Add an office or committee'} submitLabel="Save" initial={{ holder: '', email: '', ...editing.item }} onClose={() => setEditing(null)}
          check={d => ({
            title: d.title.trim() ? undefined : 'Enter the name of the office or committee.',
            email: d.email?.trim() && !isValidEmail(d.email) ? 'That email address does not look right. It should look like name@example.org.' : undefined,
          })}
          onSave={d => {
            const { holder, email, ...rest } = d;
            const item: Position = { ...rest, title: d.title.trim(), group: d.group.trim() || 'Officers', duties: d.duties.trim(), ...(holder?.trim() ? { holder: holder.trim() } : {}), ...(email?.trim() ? { email: email.trim() } : {}) };
            return save(s => ({ positions: putItem(s.positions ?? [], item, editing.before) }), `${editing.before ? 'Changed' : 'Added'} “${item.title}” in the list of offices.`);
          }}>
          {({ d, set, text, errors }) => (
            <>
              <TextField label="Office or committee" value={d.title} onChange={text('title')} error={errors.title} data-autofocus autoComplete="off" />
              <TextField label="Listed under" value={d.group} onChange={text('group')} help="For example Officers or Committees." autoComplete="off" />
              <TextField label="Who holds it" optional value={d.holder ?? ''} onChange={text('holder')} help="As it should be shown. For a committee, write the chair or all the members." autoComplete="off" />
              <TextField label="Email" optional type="email" value={d.email ?? ''} onChange={text('email')} error={errors.email} help="Use an address of the school, such as registrar@example.org, not a private one." autoComplete="off" />
              <TextAreaField label="What the job is" optional rows={8} value={d.duties} onChange={text('duties')} help="A line starting with - becomes a bullet point." />
              <CheckboxField label="Show it on the website" checked={d.published} onChange={e => set('published', e.target.checked)} />
              {d.published && (d.holder || d.email) && <Notice>Anyone on the internet can read the name and the email address. Ask the person first.</Notice>}
            </>
          )}
        </ItemForm>
      )}
      {removing && (
        <ConfirmDialog title={`Remove “${removing.title}”?`} confirmLabel="Remove it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => { if (await save(s => ({ positions: removeItem(s.positions ?? [], removing.id) }), `Removed “${removing.title}” from the list of offices.`, 'Removed.')) setRemoving(null); }}>
          <p>This does not change who can sign in. Accounts are on the Users & roles screen.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
