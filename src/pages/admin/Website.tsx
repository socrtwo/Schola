/** The public website (#/admin/website): its first page, its pages, who is who, recordings and pictures. */
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useSettings } from '../../core/react';
import { Notice, PageHeader, TabPanel, Tabs, type TabDef } from '../../ui';
import { LoadError } from './reports/shared';
import { HomeTab } from './website/HomeTab';
import { PagesTab } from './website/PagesTab';
import { PicturesTab } from './website/PicturesTab';
import { PositionsTab } from './website/PositionsTab';
import { VideosTab } from './website/VideosTab';

type Tab = 'home' | 'pages' | 'positions' | 'videos' | 'pictures';
const TABS: TabDef<Tab>[] = [
  { id: 'home', label: 'First page & menu' }, { id: 'pages', label: 'Pages' }, { id: 'positions', label: 'Officers & committees' }, { id: 'videos', label: 'Recordings' }, { id: 'pictures', label: 'Pictures' },
];

export default function Website() {
  const settings = useSettings();
  const [tab, setTab] = useState<Tab>('home');
  return (
    <div className="space-y-5">
      <PageHeader title="Website" description="What the public reads besides the classes and registration. Directions come from the venues, and classes called off show by themselves."
        actions={<a className="btn-secondary" href="#/"><ExternalLink className="w-5 h-5" aria-hidden="true" />See the website</a>} />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Website" idBase="website" />
      <TabPanel idBase="website" id={tab}>
        {tab === 'videos' ? <VideosTab /> : tab === 'pictures' ? <PicturesTab />
          : settings.error ? <LoadError what="the website" error={settings.error} />
          : settings.loading ? <p role="status">Loading…</p>
          : !settings.data ? <Notice>Finish setting up the school first.</Notice>
          : tab === 'home' ? <HomeTab settings={settings.data} />
          : tab === 'pages' ? <PagesTab settings={settings.data} /> : <PositionsTab settings={settings.data} />}
      </TabPanel>
    </div>
  );
}
