import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Clock, DollarSign, GraduationCap, MapPin, Printer, Tag } from 'lucide-react';
import { formatPrice } from '../domain/money';
import { formatPhone } from '../domain/text';
import type { Course, Settings } from '../domain/types';
import { isSafeImageUrl } from '../store/courses';
import { useDb } from '../store/hooks';
import { CheckboxField, EmptyState, Notice, PageHeader, SelectField, TextField } from '../ui';
import { OfferingPicture } from './offerings/OfferingPicture';
import { PRINT_DOC, PrintDocumentStyles, printNow } from './offerings/printing';
import { byTitle, datesLabel, FORMAT_LABELS, weekdayOf } from './offerings/shared';

/* Paper sizes in inches (width × height). */
const PAPER_SIZES = {
  'letter-portrait': { label: 'Letter, upright (8.5 × 11 in)', w: 8.5, h: 11 },
  'letter-landscape': { label: 'Letter, sideways (11 × 8.5 in)', w: 11, h: 8.5 },
  'tabloid': { label: 'Tabloid (11 × 17 in)', w: 11, h: 17 },
  'a4': { label: 'A4 (210 × 297 mm)', w: 8.27, h: 11.69 },
  'a3': { label: 'A3 (297 × 420 mm)', w: 11.69, h: 16.54 },
  'square-12': { label: 'Square (12 × 12 in)', w: 12, h: 12 },
  'flyer-half': { label: 'Half-page flyer (5.5 × 8.5 in)', w: 5.5, h: 8.5 },
} as const;
type PaperKey = keyof typeof PAPER_SIZES;

interface Theme {
  label: string;
  /** CSS background of the whole poster. */
  background: string;
  text: string;
  /** Background of the details box. */
  panel: string;
  /** Border of the poster and the details box (plain theme only). */
  border?: string;
}

/* Every theme keeps the text at a contrast of at least 4.5:1 against its background. */
const THEMES = {
  plain: { label: 'Plain — black on white (uses least ink)', background: '#ffffff', text: '#000000', panel: '#ffffff', border: '#000000' },
  cream: { label: 'Cream', background: 'linear-gradient(160deg, #fef3c7 0%, #fde68a 100%)', text: '#1f2937', panel: 'rgba(255,255,255,0.55)' },
  sunset: { label: 'Sunset orange', background: 'linear-gradient(160deg, #c2410c 0%, #7c2d12 100%)', text: '#ffffff', panel: 'rgba(0,0,0,0.25)' },
  ocean: { label: 'Ocean blue', background: 'linear-gradient(160deg, #0369a1 0%, #0c4a6e 100%)', text: '#ffffff', panel: 'rgba(0,0,0,0.25)' },
  forest: { label: 'Forest green', background: 'linear-gradient(160deg, #047857 0%, #064e3b 100%)', text: '#ffffff', panel: 'rgba(0,0,0,0.25)' },
  plum: { label: 'Plum purple', background: 'linear-gradient(160deg, #6d28d9 0%, #3b0764 100%)', text: '#ffffff', panel: 'rgba(0,0,0,0.25)' },
  rose: { label: 'Rose red', background: 'linear-gradient(160deg, #be123c 0%, #4c0519 100%)', text: '#ffffff', panel: 'rgba(0,0,0,0.25)' },
  graphite: { label: 'Graphite grey', background: 'linear-gradient(160deg, #334155 0%, #0f172a 100%)', text: '#ffffff', panel: 'rgba(0,0,0,0.25)' },
} satisfies Record<string, Theme>;
type ThemeKey = keyof typeof THEMES;

/**
 * The poster is drawn in "em" units that follow its own width, so the preview
 * on screen and the sheet of paper are the same drawing at different sizes.
 * One em is 1/51 of the width (16px on Letter paper), reduced on wide, short
 * paper so everything still fits.
 */
const POSTER_FONT_SIZE = 'min(calc(100cqw / 51), calc(100cqh / 66))';

/** Printable poster or flyer for one offering. Only the poster itself goes on paper. */
export default function Posters() {
  const db = useDb();
  const [selectedId, setSelectedId] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [paper, setPaper] = useState<PaperKey>('letter-portrait');
  const [theme, setTheme] = useState<ThemeKey>('plain');
  const [tagline, setTagline] = useState('');
  const [printProblem, setPrintProblem] = useState(false);

  const options = useMemo(
    () => db.courses.filter(c => includeArchived || !c.archived).sort(byTitle),
    [db.courses, includeArchived],
  );
  const course = options.find(c => c.id === selectedId) ?? options[0];
  const archivedCount = db.courses.filter(c => c.archived).length;
  const size = PAPER_SIZES[paper];

  if (db.courses.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Posters" description="Make a printable poster or flyer for any offering." />
        <EmptyState
          icon={<Printer className="w-10 h-10" />}
          title="No offerings to make a poster for"
          action={<Link to="/offerings" className="btn-primary">Go to Offerings</Link>}
        >
          Add a class on the Offerings page first. Its title, description, dates and fee are used for the poster.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PrintDocumentStyles page={`size: ${size.w}in ${size.h}in; margin: 0;`} />
      <style>{`
@media print {
  .schola-poster-frame {
    width: ${size.w}in !important; max-width: none !important;
    height: calc(${size.h}in - 0.02in) !important; aspect-ratio: auto !important;
    margin: 0 !important; box-shadow: none !important; border-radius: 0 !important;
    overflow: hidden !important; break-inside: avoid;
  }
}
`}</style>

      <PageHeader
        title="Posters"
        description="Choose an offering to see a poster for it, then print it. To make a file you can email or post online, choose “Save as PDF” in the print window."
        actions={course && (
          <button type="button" className="btn-primary" onClick={() => setPrintProblem(!printNow())}>
            <Printer className="w-5 h-5" aria-hidden="true" />Print poster
          </button>
        )}
      />

      {printProblem && (
        <p role="alert" className="field-error print:hidden">
          Printing could not be started from this button on this device. Use your browser's own Print command instead.
        </p>
      )}

      <div className="card space-y-4 print:hidden">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-3">
            <SelectField
              label="Offering"
              value={course?.id ?? ''}
              onChange={e => setSelectedId(e.target.value)}
              disabled={options.length === 0}
            >
              {options.length === 0 && <option value="">No active offerings</option>}
              {options.map(c => (
                <option key={c.id} value={c.id}>
                  {[c.title, c.term, FORMAT_LABELS[c.format], c.archived ? 'archived' : ''].filter(Boolean).join(' — ')}
                </option>
              ))}
            </SelectField>
            <CheckboxField
              label={`Include archived offerings (${archivedCount})`}
              checked={includeArchived}
              onChange={e => setIncludeArchived(e.target.checked)}
            />
          </div>
          <TextField
            label="Line above the title"
            optional
            help="A few words such as the term or the name of a series."
            value={tagline}
            onChange={e => setTagline(e.target.value)}
            autoComplete="off"
          />
          <SelectField
            label="Paper size"
            help="Choose the same paper in the print window."
            value={paper}
            onChange={e => setPaper(e.target.value as PaperKey)}
          >
            {(Object.keys(PAPER_SIZES) as PaperKey[]).map(k => <option key={k} value={k}>{PAPER_SIZES[k].label}</option>)}
          </SelectField>
          <SelectField
            label="Colours"
            help="Coloured posters use much more ink. If the colour is missing on paper, turn on “Background graphics” in the print window."
            value={theme}
            onChange={e => setTheme(e.target.value as ThemeKey)}
          >
            {(Object.keys(THEMES) as ThemeKey[]).map(k => <option key={k} value={k}>{THEMES[k].label}</option>)}
          </SelectField>
        </div>
      </div>

      {!course ? (
        <Notice tone="info" title="Every offering is archived.">
          Tick “Include archived offerings” above to make a poster for one of them, or add a new offering on
          the <Link to="/offerings" className="underline font-semibold">Offerings page</Link>.
        </Notice>
      ) : (
        <section aria-labelledby="poster-preview-heading" className="space-y-3">
          <h2 id="poster-preview-heading" className="text-lg font-semibold text-gray-900 print:hidden">
            Preview
            <span className="font-normal text-base text-gray-700"> — shown smaller than it prints; on paper it fills the sheet</span>
          </h2>
          {course.imageUrl && !isSafeImageUrl(course.imageUrl) && (
            <div className="print:hidden">
              <Notice tone="warning" title="This offering's picture is left off the poster.">
                Its picture address cannot be used: it must be a web address that starts with https://. Correct it
                on the <Link to={`/offerings?edit=${encodeURIComponent(course.id)}`} className="underline font-semibold">Offerings page</Link>.
              </Notice>
            </div>
          )}
          {!db.settings.orgName.trim() && (
            <div className="print:hidden">
              <Notice tone="info">
                The poster does not name your school yet. Add its name and phone number
                in <Link to="/settings" className="underline font-semibold">Settings</Link> and they will appear here.
              </Notice>
            </div>
          )}
          <div
            className={`${PRINT_DOC} schola-poster-frame mx-auto w-full overflow-hidden bg-white shadow-2xl`}
            style={{ maxWidth: `${size.w}in`, aspectRatio: `${size.w} / ${size.h}`, containerType: 'size' }}
          >
            <Poster course={course} settings={db.settings} theme={THEMES[theme]} tagline={tagline.trim()} />
          </div>
        </section>
      )}
    </div>
  );
}

function Poster({ course, settings, theme, tagline }: { course: Course; settings: Settings; theme: Theme; tagline: string }) {
  const hasPicture = Boolean(course.imageUrl && isSafeImageUrl(course.imageUrl));
  const orgName = settings.orgName.trim();
  const orgTagline = settings.orgTagline.trim();
  const helpPhone = settings.helpPhone.trim();
  const weekday = weekdayOf(course.day);
  const when = [weekday ? `${weekday}s` : course.day.trim(), course.time.trim()].filter(Boolean).join(' · ');
  const fee = course.feeCents === 0
    ? (course.doorPriceCents > 0 ? `Free to enroll · ${formatPrice(course.doorPriceCents)} at the door` : 'Free')
    : `${formatPrice(course.feeCents)} registered${course.doorPriceCents > 0 ? ` · ${formatPrice(course.doorPriceCents)} at the door` : ''}`;
  const titleSize = course.title.length <= 26 ? '4.5em' : course.title.length <= 52 ? '3.5em' : '2.7em';

  const frame: CSSProperties = {
    fontSize: POSTER_FONT_SIZE,
    background: theme.background,
    color: theme.text,
    // Ask the browser to print the background as shown; some still need "Background graphics" ticked.
    printColorAdjust: 'exact',
    WebkitPrintColorAdjust: 'exact',
    boxShadow: theme.border ? `inset 0 0 0 0.35em ${theme.border}` : undefined,
  };

  return (
    <article aria-label={`Poster for ${course.title}`} className="relative flex h-full w-full flex-col overflow-hidden" style={frame}>
      <header className="flex items-center justify-between gap-[1em] px-[2.5em] pt-[2.2em]">
        <div className="flex min-w-0 items-center gap-[0.7em]">
          <GraduationCap className="shrink-0" style={{ width: '2.2em', height: '2.2em' }} aria-hidden="true" />
          {(orgName || orgTagline) && (
            <div className="min-w-0">
              {orgName && <p className="text-[1.3em] font-bold leading-tight">{orgName}</p>}
              {orgTagline && <p className="text-[0.95em] leading-tight">{orgTagline}</p>}
            </div>
          )}
        </div>
        <p className="shrink-0 text-[0.95em] font-semibold uppercase tracking-[0.2em]">{FORMAT_LABELS[course.format]}</p>
      </header>

      {hasPicture && (
        <OfferingPicture
          url={course.imageUrl}
          title={course.title}
          alt=""
          className="mx-[2.5em] mt-[1.5em] h-[28%] shrink-0 rounded-[1em]"
          placeholderClassName="print:hidden"
          brokenText="The picture could not be loaded, so it will be left off the printed poster. Check its address on the Offerings page, or try again when this device is online."
        />
      )}

      <div className="px-[2.5em] mt-[1.6em]">
        {tagline && <p className="mb-[0.6em] text-[1em] font-semibold uppercase tracking-[0.25em]">{tagline}</p>}
        <h3 className="line-clamp-3 font-extrabold leading-[1.03] tracking-tight" style={{ fontSize: titleSize }}>
          {course.title}
        </h3>
        {course.instructor && <p className="mt-[0.5em] text-[1.35em]">with {course.instructor}</p>}
      </div>

      {course.description && (
        <p className={`px-[2.5em] mt-[1em] min-h-0 shrink text-[1.15em] leading-[1.5] ${hasPicture ? 'line-clamp-5' : 'line-clamp-[9]'}`}>
          {course.description}
        </p>
      )}

      <div className="flex-1" />

      <dl
        className="mx-[2.5em] mb-[1.2em] mt-[1em] grid shrink-0 grid-cols-2 gap-x-[1.5em] gap-y-[0.8em] rounded-[0.8em] p-[1.3em] text-[1.15em] leading-snug"
        style={{ background: theme.panel, border: theme.border ? `0.12em solid ${theme.border}` : undefined }}
      >
        <PosterFact icon={<Clock style={ICON} aria-hidden="true" />} label="Day and time">
          {when || 'Day and time to be announced'}
        </PosterFact>
        <PosterFact icon={<CalendarDays style={ICON} aria-hidden="true" />} label="Dates">{datesLabel(course)}</PosterFact>
        {course.location && (
          <PosterFact icon={<MapPin style={ICON} aria-hidden="true" />} label="Location">{course.location}</PosterFact>
        )}
        <PosterFact icon={<DollarSign style={ICON} aria-hidden="true" />} label="Fee">{fee}</PosterFact>
        {course.category && (
          <PosterFact icon={<Tag style={ICON} aria-hidden="true" />} label="Category">{course.category}</PosterFact>
        )}
      </dl>

      <footer className="flex shrink-0 items-end justify-between gap-[1.5em] px-[2.5em] pb-[2.2em] text-[1.05em] leading-snug">
        <div>
          <p className="text-[1.15em] font-bold">How to register</p>
          <p>
            Sign up at the registration desk{orgName ? ` of ${orgName}` : ''}.
            {helpPhone && ` Questions? Call ${formatPhone(helpPhone)}.`}
          </p>
        </div>
        {course.code && (
          <div className="shrink-0 text-right">
            <p className="text-[0.8em] font-semibold uppercase tracking-wide">Offering code</p>
            <p className="font-bold">{course.code}</p>
          </div>
        )}
      </footer>
    </article>
  );
}

const ICON: CSSProperties = { width: '1.35em', height: '1.35em', flexShrink: 0, marginTop: '0.05em' };

function PosterFact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-[0.6em]">
      {icon}
      <div className="min-w-0">
        <dt className="sr-only">{label}</dt>
        <dd className="break-words">{children}</dd>
      </div>
    </div>
  );
}
