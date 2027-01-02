/** The first page and the frame of the public website: news, picture, menu links, small print, and the page on giving. */
import { useState, type FormEvent } from 'react';
import { BookOpen, Plus } from 'lucide-react';
import { describeError } from '../../../core/errors';
import { newId } from '../../../core/ids';
import { moveItem, nextOrder, putItem, removeItem } from '../../../core/lists';
import { SITE_COLORS, type HomeContent, type MenuLink, type NewsLine, type Settings, type SiteColors } from '../../../core/model';
import { useStore } from '../../../core/react';
import { homeContent, safeWebAddress } from '../../../core/site';
import { fileSlug } from '../../../core/text';
import { CheckboxField, PictureField, pictureDraft, saveWithPicture, TextAreaField, TextField, useToast } from '../../../ui';
import { ItemForm } from '../../shared/forms/ItemForm';
import { ListActions } from '../../shared/forms/ListActions';
import { useSettingsSave } from '../../shared/forms/useSettingsSave';
import { useCatalogRecords } from '../catalog/data';

const byOrder = <T extends { order: number }>(list: readonly T[]) => [...list].sort((a, b) => a.order - b.order);
/** As in src/index.css. */
const COLORS: Record<SiteColors, { label: string; swatches: [string, string] }> = {
  navy: { label: 'Navy and gold', swatches: ['#1e3a5f', '#fcd34d'] }, plum: { label: 'Purple and lime', swatches: ['#52276f', '#dbe87d'] },
  forest: { label: 'Green and gold', swatches: ['#1a5140', '#fcd34d'] }, wine: { label: 'Wine red and apricot', swatches: ['#6b1d3a', '#fbd38d'] },
};
/** The settings could not be saved, and that has been said already. */
class NotSaved extends Error {}
const NOT_AN_ADDRESS = 'Enter the whole web address, starting with https://.';

export function HomeTab({ settings }: { settings: Settings }) {
  const save = useSettingsSave();
  const home = homeContent(settings);
  const news = byOrder(home.news);
  const links = byOrder(home.links);
  const [line, setLine] = useState<{ item: NewsLine; before: NewsLine | null } | null>(null);
  const [link, setLink] = useState<{ item: MenuLink; before: MenuLink | null } | null>(null);
  /** Changes one part of the first page as it is now, and leaves the rest alone. */
  const change = (part: (now: HomeContent) => Partial<HomeContent>, summary: string, message?: string) =>
    save(s => { const now = homeContent(s); return { home: { ...now, ...part(now) } }; }, summary, message);

  return (
    <div className="space-y-6">
      <section className="card space-y-4" aria-labelledby="home-news">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="home-news" className="text-xl font-bold">News</h2>
          <button type="button" className="btn-primary" onClick={() => setLine({ item: { id: newId(), text: '', published: true, order: nextOrder(news) }, before: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add news</button>
        </div>
        <p className="text-base text-gray-800">Short lines at the top of the first page, for example “Registration opens on Monday”.</p>
        {news.length > 0 && (
          <ol className="space-y-3">
            {news.map((n, i) => (
              <li key={n.id} className="border border-gray-300 rounded-xl p-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <p className="text-base break-words">{n.text}{!n.published && <span className="block text-gray-700">Not shown</span>}</p>
                <ListActions name={n.text} first={i === 0} last={i === news.length - 1} onEdit={() => setLine({ item: n, before: n })}
                  onMove={by => void change(h => ({ news: moveItem(byOrder(h.news), n.id, by) }), 'Moved a line of news on the website.')}
                  onRemove={() => void change(h => ({ news: removeItem(h.news, n.id) }), `Removed the news “${n.text}” from the website.`, 'Removed.')} />
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card space-y-4" aria-labelledby="home-links">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="home-links" className="text-xl font-bold">Links in the menu</h2>
          <button type="button" className="btn-primary" onClick={() => setLink({ item: { id: newId(), label: '', url: '', order: nextOrder(links) }, before: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a link</button>
        </div>
        <p className="text-base text-gray-800">Documents (PDF) and other websites. Your own pages are on the Pages tab.</p>
        {links.length > 0 && (
          <ol className="space-y-3">
            {links.map((l, i) => (
              <li key={l.id} className="border border-gray-300 rounded-xl p-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <p className="text-base min-w-0"><span className="font-semibold">{l.label}</span><span className="block text-gray-700 break-all">{l.url}</span></p>
                <ListActions name={l.label} first={i === 0} last={i === links.length - 1} onEdit={() => setLink({ item: l, before: l })}
                  onMove={by => void change(h => ({ links: moveItem(byOrder(h.links), l.id, by) }), 'Moved a link in the website’s menu.')}
                  onRemove={() => void change(h => ({ links: removeItem(h.links, l.id) }), `Removed the link “${l.label}” from the website’s menu.`, 'Removed.')} />
              </li>
            ))}
          </ol>
        )}
      </section>

      <FrameForm key={settings.version} home={home} onSave={change} />

      {line && (
        <ItemForm title={line.before ? 'Change the news' : 'Add news'} submitLabel="Save" initial={line.item} onClose={() => setLine(null)}
          check={d => ({ text: d.text.trim() ? undefined : 'Enter the news.' })}
          onSave={d => change(h => ({ news: putItem(h.news, { ...d, text: d.text.trim() }, line.before) }), `${line.before ? 'Changed' : 'Added'} the news “${d.text.trim()}” on the website.`)}>
          {({ d, set, text, errors }) => (
            <>
              <TextAreaField label="News" rows={3} value={d.text} onChange={text('text')} error={errors.text} data-autofocus />
              <CheckboxField label="Show it on the website" checked={d.published} onChange={e => set('published', e.target.checked)} />
            </>
          )}
        </ItemForm>
      )}
      {link && (
        <ItemForm title={link.before ? `Change “${link.before.label}”` : 'Add a link'} submitLabel="Save the link" initial={link.item} onClose={() => setLink(null)}
          check={d => ({ label: d.label.trim() ? undefined : 'Enter the word that shows in the menu.', url: safeWebAddress(d.url) ? undefined : NOT_AN_ADDRESS })}
          onSave={d => change(h => ({ links: putItem(h.links, { ...d, label: d.label.trim(), url: d.url.trim() }, link.before) }), `${link.before ? 'Changed' : 'Added'} the link “${d.label.trim()}” in the website’s menu.`)}>
          {({ d, text, errors }) => (
            <>
              <TextField label="Word in the menu" value={d.label} onChange={text('label')} error={errors.label} data-autofocus autoComplete="off" />
              <TextField label="Web address" type="url" value={d.url} onChange={text('url')} error={errors.url} autoComplete="off" help="Starting with https://. It opens in a new tab." />
            </>
          )}
        </ItemForm>
      )}
    </div>
  );
}

/** Everything on this tab that is not a list, saved together. */
function FrameForm({ home, onSave }: { home: HomeContent; onSave: (part: (now: HomeContent) => Partial<HomeContent>, summary: string) => Promise<boolean> }) {
  const store = useStore();
  const toast = useToast();
  const { catalog, registerUrl, records } = useCatalogRecords(null);
  const [picture, setPicture] = useState(pictureDraft({ attachmentId: home.pictureAttachmentId, url: home.pictureUrl }));
  const [drawing, setDrawing] = useState(false);
  const [d, setD] = useState({
    showTerm: home.showTerm, colors: home.colors ?? 'navy', pictureAlt: home.pictureAlt ?? '', footer: home.footer ?? '',
    published: home.donate.published, label: home.donate.label, body: home.donate.body, url: home.donate.url ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const text = (k: 'pictureAlt' | 'footer' | 'label' | 'body' | 'url') => (e: { target: { value: string } }) => setD(x => ({ ...x, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const found: Record<string, string> = {};
    if (picture.url.trim() && !safeWebAddress(picture.url)) found.pictureUrl = NOT_AN_ADDRESS;
    if ((picture.url.trim() || picture.attachmentId || picture.file) && !d.pictureAlt.trim()) found.pictureAlt = 'Say in a few words what the picture shows, for people who cannot see it.';
    if (d.url.trim() && !safeWebAddress(d.url)) found.url = NOT_AN_ADDRESS;
    if (d.published && !d.label.trim()) found.label = 'Enter the word on the button, for example Donate.';
    if (d.published && !d.body.trim()) found.body = 'Enter what the page should say.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    const opt = (s: string) => s.trim() || undefined;
    // onSave reports failures itself; here they only keep the old picture in place.
    const saved = await saveWithPicture(store, picture, { purpose: 'image' }, home.pictureAttachmentId, async at => {
      const ok = await onSave(() => ({
        showTerm: d.showTerm, colors: d.colors, pictureUrl: opt(at.url), pictureAttachmentId: at.attachmentId, pictureAlt: opt(d.pictureAlt), footer: opt(d.footer),
        donate: { published: d.published, label: d.label.trim(), body: d.body.trim(), ...(opt(d.url) ? { url: d.url.trim() } : {}) },
      }), 'Changed the first page of the website.');
      if (!ok) throw new NotSaved();
      return at;
    }).catch((err: unknown) => { if (!(err instanceof NotSaved)) toast.error(`The picture could not be kept: ${describeError(err)}`); return null; });
    if (saved) setPicture(pictureDraft(saved));
    setSaving(false);
  };
  const useCover = async () => {
    if (!records || !catalog) return;
    setDrawing(true);
    try {
      const { coverPicture } = await import('./coverPicture');
      const blob = await coverPicture(store, catalog, { settings: records.settings, term: records.term, offerings: records.offerings, registerUrl });
      setPicture({ attachmentId: null, url: '', file: { name: `${fileSlug(catalog.name, 'catalog')}-cover.jpg`, blob, src: URL.createObjectURL(blob) } });
      setD(x => ({ ...x, pictureAlt: `Cover of the ${catalog.name}` }));
    } catch (err) { toast.error(`The cover could not be drawn: ${describeError(err)}`); }
    setDrawing(false);
  };
  return (
    <form noValidate onSubmit={submit} className="card space-y-5" aria-labelledby="home-frame">
      <h2 id="home-frame" className="text-xl font-bold">Picture, colors, term, small print and giving</h2>
      <PictureField label="Large picture" urlLabel="Address of the large picture" draft={picture} onChange={setPicture} urlError={errors.pictureUrl} busy={setDrawing}
        help="On the first page, and on the page registration opens with. An upright picture, like the cover of the catalog, stands there as a whole. Use only pictures the school may use." />
      {catalog && (
        <div>
          <button type="button" className="btn-secondary" onClick={() => void useCover()} disabled={drawing}><BookOpen className="w-5 h-5" aria-hidden="true" />{drawing ? 'One moment…' : `Use the cover of the ${catalog.name}`}</button>
          <p className="field-help mt-1">Draws the cover as it is now. If you change the cover later, press this again.</p>
        </div>
      )}
      <TextField label="What the picture shows" optional value={d.pictureAlt} onChange={text('pictureAlt')} error={errors.pictureAlt} autoComplete="off" help="Read aloud to people who cannot see it." />
      <fieldset>
        <legend className="field-label">Colors of the website</legend>
        <div className="flex flex-wrap gap-3">
          {SITE_COLORS.map(c => (
            <label key={c} className={`flex items-center gap-3 min-h-[44px] rounded-xl border-2 px-3 py-2 cursor-pointer ${d.colors === c ? 'border-blue-700 bg-blue-50' : 'border-gray-300'}`}>
              <input type="radio" name="site-colors" value={c} checked={d.colors === c} onChange={() => setD(x => ({ ...x, colors: c }))} className="w-5 h-5" />
              <span aria-hidden="true" className="flex rounded overflow-hidden border border-gray-400">{COLORS[c].swatches.map(x => <span key={x} className="w-7 h-7" style={{ backgroundColor: x }} />)}</span>
              {COLORS[c].label}
            </label>
          ))}
        </div>
      </fieldset>
      <CheckboxField label="Show the name of the current term under the menu" checked={d.showTerm} onChange={e => setD(x => ({ ...x, showTerm: e.target.checked }))} />
      <TextAreaField label="Small print at the bottom of every page" optional rows={3} value={d.footer} onChange={text('footer')} />
      <CheckboxField label="Show a button and a page on giving to the school" checked={d.published} onChange={e => setD(x => ({ ...x, published: e.target.checked }))} />
      {d.published && (
        <>
          <TextField label="Word on the button" value={d.label} onChange={text('label')} error={errors.label} autoComplete="off" className="sm:max-w-xs" />
          <TextAreaField label="What the page says" rows={6} value={d.body} onChange={text('body')} error={errors.body} help="How to give by check is added by itself from the school profile." />
          <TextField label="Web address for giving online" optional type="url" value={d.url} onChange={text('url')} error={errors.url} autoComplete="off" help="The school’s own page at its payment service. Schola does not take the money itself." />
        </>
      )}
      <button type="submit" className="btn-primary" disabled={saving || drawing}>{saving ? 'Saving…' : 'Save'}</button>
    </form>
  );
}
