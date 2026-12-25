import { useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import { newId } from '../../../core/ids';
import { moveItem, nextOrder, putItem, removeItem } from '../../../core/lists';
import type { Settings, SitePage } from '../../../core/model';
import { HOME_SLUG, pageProblems, sitePages, slugFor, STARTER_PAGES } from '../../../core/site';
import { CheckboxField, ConfirmDialog, EmptyState, TextAreaField, TextField } from '../../../ui';
import { ItemForm } from '../../shared/forms/ItemForm';
import { ListActions } from '../../shared/forms/ListActions';
import { useSettingsSave } from '../../shared/forms/useSettingsSave';

export function PagesTab({ settings }: { settings: Settings }) {
  const save = useSettingsSave();
  const pages = sitePages(settings);
  const [editing, setEditing] = useState<{ page: SitePage; before: SitePage | null } | null>(null);
  const [removing, setRemoving] = useState<SitePage | null>(null);
  const blank = (over: Partial<SitePage> = {}): SitePage => ({ id: newId(), slug: '', title: '', body: '', published: false, inMenu: true, order: nextOrder(pages), ...over });
  const missing = STARTER_PAGES.filter(s => !pages.some(p => p.slug === s.slug));

  return (
    <div className="space-y-4">
      <p className="text-base text-gray-800">
        Pages the public can read. Nothing shows until you tick “Show it on the website”. A page with the address “{HOME_SLUG}” becomes the first page visitors see;
        without one, the website opens with the list of classes.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => setEditing({ page: blank(), before: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a page</button>
        {missing.length > 0 && (
          <button type="button" className="btn-secondary" onClick={() => void save(
            s => { const have = sitePages(s); let order = nextOrder(have); return { sitePages: [...have, ...missing.map(m => ({ ...m, id: newId(), order: order++ }))] }; },
            'Added starting pages for the website (not published).', 'Added. Change their text, then show them on the website.')}>
            Add starting pages ({missing.map(m => m.title).join(', ')})
          </button>
        )}
      </div>
      {pages.length === 0 ? <EmptyState icon={<FileText className="w-10 h-10" />} title="No pages yet">For example About us, Bylaws, or How to apply for an award.</EmptyState> : (
        <ol className="space-y-3">
          {pages.map((p, i) => (
            <li key={p.id} className="card flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-lg font-semibold">{p.title}</h3>
                <p className="text-base text-gray-700">
                  {p.published ? (p.slug === HOME_SLUG ? 'On the website: the first page' : `On the website${p.inMenu ? ', in the menu' : ', not in the menu'}`) : 'Not on the website yet'} · address: {p.slug}
                </p>
                {p.published && <a className="underline text-blue-800 font-semibold inline-flex items-center min-h-[44px]" href={p.slug === HOME_SLUG ? '#/' : `#/page/${p.slug}`}>See it on the website</a>}
              </div>
              <ListActions name={p.title} first={i === 0} last={i === pages.length - 1} onEdit={() => setEditing({ page: p, before: p })} onRemove={() => setRemoving(p)}
                onMove={by => void save(s => ({ sitePages: moveItem(sitePages(s), p.id, by) }), `Moved the website page “${p.title}”.`)} />
            </li>
          ))}
        </ol>
      )}
      {editing && (
        <ItemForm title={editing.before ? `Change “${editing.before.title}”` : 'Add a page'} submitLabel="Save the page" initial={editing.page} onClose={() => setEditing(null)}
          check={d => pageProblems({ ...d, slug: d.slug || slugFor(d.title) }, pages)}
          onSave={d => {
            const page = { ...d, title: d.title.trim(), slug: d.slug || slugFor(d.title), body: d.body.trim() };
            return save(s => ({ sitePages: putItem(s.sitePages ?? [], page, editing.before) }), `${editing.before ? 'Changed' : 'Added'} the website page “${page.title}”.`);
          }}>
          {({ d, set, text, errors }) => (
            <>
              <TextField label="Title" value={d.title} onChange={text('title')} error={errors.title} data-autofocus autoComplete="off" />
              <TextField label="Address" optional value={d.slug} onChange={text('slug')} error={errors.slug} autoComplete="off" help={`The end of the page's web address. Leave blank to make it from the title${d.title.trim() && !d.slug ? `: ${slugFor(d.title)}` : ''}.`} />
              <TextAreaField label="Text" rows={14} value={d.body} onChange={text('body')} error={errors.body}
                help="Start a new paragraph with an empty line. A line starting with # becomes a heading; one starting with - becomes a bullet point. Complete web addresses become links." />
              <CheckboxField label="Show it on the website" checked={d.published} onChange={e => set('published', e.target.checked)} />
              {(d.slug || slugFor(d.title)) !== HOME_SLUG && <CheckboxField label="List it in the menu" checked={d.inMenu} onChange={e => set('inMenu', e.target.checked)} />}
            </>
          )}
        </ItemForm>
      )}
      {removing && (
        <ConfirmDialog title={`Remove the page “${removing.title}”?`} confirmLabel="Remove it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => { if (await save(s => ({ sitePages: removeItem(s.sitePages ?? [], removing.id) }), `Removed the website page “${removing.title}”.`, 'Removed.')) setRemoving(null); }}>
          <p>Its text is deleted. To hide it for a while, untick “Show it on the website” instead.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
