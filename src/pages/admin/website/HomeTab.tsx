/** The first page and the frame of the public website: news, picture, menu links, small print, and the page on giving. */
import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { newId } from '../../../core/ids';
import { moveItem, nextOrder, putItem, removeItem } from '../../../core/lists';
import type { HomeContent, MenuLink, NewsLine, Settings } from '../../../core/model';
import { homeContent, safeWebAddress } from '../../../core/site';
import { CheckboxField, TextAreaField, TextField } from '../../../ui';
import { ItemForm } from '../../shared/forms/ItemForm';
import { ListActions } from '../../shared/forms/ListActions';
import { useSettingsSave } from '../../shared/forms/useSettingsSave';

const byOrder = <T extends { order: number }>(list: readonly T[]) => [...list].sort((a, b) => a.order - b.order);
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
  const [d, setD] = useState({
    showTerm: home.showTerm, pictureUrl: home.pictureUrl ?? '', pictureAlt: home.pictureAlt ?? '', footer: home.footer ?? '',
    published: home.donate.published, label: home.donate.label, body: home.donate.body, url: home.donate.url ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const text = (k: 'pictureUrl' | 'pictureAlt' | 'footer' | 'label' | 'body' | 'url') => (e: { target: { value: string } }) => setD(x => ({ ...x, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const found: Record<string, string> = {};
    if (d.pictureUrl.trim() && !safeWebAddress(d.pictureUrl)) found.pictureUrl = NOT_AN_ADDRESS;
    if (d.pictureUrl.trim() && !d.pictureAlt.trim()) found.pictureAlt = 'Say in a few words what the picture shows, for people who cannot see it.';
    if (d.url.trim() && !safeWebAddress(d.url)) found.url = NOT_AN_ADDRESS;
    if (d.published && !d.label.trim()) found.label = 'Enter the word on the button, for example Donate.';
    if (d.published && !d.body.trim()) found.body = 'Enter what the page should say.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    const opt = (s: string) => s.trim() || undefined;
    await onSave(() => ({
      showTerm: d.showTerm, pictureUrl: opt(d.pictureUrl), pictureAlt: opt(d.pictureAlt), footer: opt(d.footer),
      donate: { published: d.published, label: d.label.trim(), body: d.body.trim(), ...(opt(d.url) ? { url: d.url.trim() } : {}) },
    }), 'Changed the first page of the website.');
    setSaving(false);
  };
  return (
    <form noValidate onSubmit={submit} className="card space-y-5" aria-labelledby="home-frame">
      <h2 id="home-frame" className="text-xl font-bold">Picture, term, small print and giving</h2>
      <TextField label="Address of the large picture" optional type="url" value={d.pictureUrl} onChange={text('pictureUrl')} error={errors.pictureUrl} autoComplete="off"
        help="Starting with https://. Use only pictures the school may use. Uploading picture files comes in a later version." />
      <TextField label="What the picture shows" optional value={d.pictureAlt} onChange={text('pictureAlt')} error={errors.pictureAlt} autoComplete="off" help="Read aloud to people who cannot see it." />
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
      <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
    </form>
  );
}
