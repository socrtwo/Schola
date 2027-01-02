/** Pictures and printed catalogs that visitors may see, from the school's own files. */
import { useEffect, useState } from 'react';
import { BookOpen, Download } from 'lucide-react';
import type { PublicCatalogFile, PublicRegistrationApi } from '../../core/publicRegistration';
import { usePublicApi } from '../../core/react';
import { PDF_TYPE, useSaveFile } from '../../ui/download';

const opened = new WeakMap<PublicRegistrationApi, Map<string, Promise<string | null>>>();

function addressOf(api: PublicRegistrationApi, key: string): Promise<string | null> {
  let cache = opened.get(api);
  if (!cache) { cache = new Map(); opened.set(api, cache); }
  let found = cache.get(key);
  if (!found) {
    found = (api.openFile?.(key) ?? Promise.resolve(null)).then(b => (b ? URL.createObjectURL(b) : null), () => null);
    cache.set(key, found);
    void found.then(url => { if (!url) cache!.delete(key); });
  }
  return found;
}

/** Where to show a kept file or a picture on the web from. */
export function usePictureAddress(url: string | undefined, key: string | null | undefined): { src: string | null; loading: boolean } {
  const api = usePublicApi();
  const [found, setFound] = useState<{ key: string; src: string | null } | null>(null);
  useEffect(() => {
    if (!key || !api) return;
    let live = true;
    void addressOf(api, key).then(src => { if (live) setFound({ key, src }); });
    return () => { live = false; };
  }, [api, key]);
  const here = key && found?.key === key ? found : null;
  return { src: here?.src ?? url?.trim() ?? null, loading: !!key && !!api && !here };
}

/** Nothing at all, when there is no picture or it cannot be loaded. */
export function PublicPicture({ url, fileKey, alt, className }: { url?: string; fileKey?: string | null; alt: string; className: string }) {
  const { src: shown, loading } = usePictureAddress(url, fileKey);
  const [broken, setBroken] = useState<string | null>(null);
  // Keeps its place while it is on the way, so that the page does not jump.
  if (loading) return <div className={className} aria-hidden="true" />;
  return !shown || broken === shown ? null : <img src={shown} alt={alt} loading="lazy" className={className} onError={() => setBroken(shown)} />;
}

const megabytes = (size: number) => (size < 100_000 ? '' : ` (PDF, ${(size / 1_048_576).toFixed(1)} MB)`);

/** The printed catalog of the term, to read or to print. */
export function CatalogDownloads({ catalogs }: { catalogs: readonly PublicCatalogFile[] | undefined }) {
  const api = usePublicApi();
  const saveFile = useSaveFile();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  if (!catalogs?.length || !api?.openFile) return null;
  const download = async (c: PublicCatalogFile) => {
    setBusy(c.key); setProblem(false);
    try {
      const blob = await api.openFile!(c.key);
      if (blob) await saveFile(c.fileName, new Uint8Array(await blob.arrayBuffer()), PDF_TYPE);
      else setProblem(true);
    } catch { setProblem(true); }
    setBusy(null);
  };
  return (
    <section aria-label="Printed catalog" className="flex flex-wrap items-center gap-3">
      {catalogs.slice(0, 2).map(c => (
        <button key={c.key} type="button" className="btn-xl-secondary" disabled={busy !== null} onClick={() => void download(c)}>
          {busy === c.key ? <BookOpen className="w-5 h-5" aria-hidden="true" /> : <Download className="w-5 h-5" aria-hidden="true" />}
          {busy === c.key ? 'Getting the catalog…' : `Download the ${c.name}${megabytes(c.size)}`}
        </button>
      ))}
      {problem && <p role="alert" className="text-lg text-red-800">The catalog could not be downloaded. Please try again.</p>}
    </section>
  );
}
