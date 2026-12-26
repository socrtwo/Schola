import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

/** Page title with a one-line explanation and the page's main buttons. */
export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between print:hidden">
      <div className="sm:flex-1 sm:basis-80">
        <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
        {description && <p className="text-gray-700 text-base mt-1 max-w-3xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 max-w-full">{actions}</div>}
    </div>
  );
}

/** What to show when a list has nothing in it yet: say why, and what to do next. */
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card text-center py-10">
      {icon && <div className="mx-auto mb-3 text-gray-500 flex justify-center" aria-hidden="true">{icon}</div>}
      <p className="text-lg font-semibold text-gray-900">{title}</p>
      {children && <div className="text-base text-gray-700 mt-1 max-w-xl mx-auto">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

/** Small tag marking a record that belongs to the built-in demonstration data. */
export function DemoBadge() {
  return (
    <span className="badge bg-amber-100 text-amber-900 border border-amber-300" title="Part of the built-in demonstration data, not a real record">
      Demo
    </span>
  );
}

type Tone = 'info' | 'warning' | 'danger' | 'success';
const TONES: Record<Tone, string> = {
  info: 'bg-blue-50 border-blue-300 text-blue-950',
  warning: 'bg-amber-50 border-amber-400 text-amber-950',
  danger: 'bg-red-50 border-red-400 text-red-950',
  success: 'bg-green-50 border-green-400 text-green-950',
};

/** Boxed notice inside a page. Use tone "danger" only for things that need action. */
export function Notice({ tone = 'info', title, children, action }: { tone?: Tone; title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`border rounded-xl px-4 py-3 text-base ${TONES[tone]}`} role={tone === 'danger' ? 'alert' : undefined}>
      {title && <p className="font-semibold">{title}</p>}
      <div className={title ? 'mt-0.5' : ''}>{children}</div>
      {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export interface TabDef<T extends string> { id: T; label: string; icon?: ReactNode }

/**
 * Tab strip following the WAI-ARIA tabs pattern: arrow keys move between
 * tabs, and each tab is tied to its panel. Render the panel with
 * `<TabPanel tabsId=... id=...>`.
 */
export function Tabs<T extends string>({ tabs, value, onChange, label, idBase }: {
  tabs: TabDef<T>[]; value: T; onChange: (id: T) => void; label: string; idBase: string;
}) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const onKeyDown = (e: KeyboardEvent) => {
    const i = tabs.findIndex(t => t.id === value);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].id);
    refs.current.get(tabs[next].id)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex flex-wrap gap-1 border-b border-gray-300 print:hidden">
      {tabs.map(t => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            ref={el => { if (el) refs.current.set(t.id, el); else refs.current.delete(t.id); }}
            type="button"
            role="tab"
            id={`${idBase}-tab-${t.id}`}
            aria-selected={active}
            aria-controls={`${idBase}-panel-${t.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={[
              '-mb-px inline-flex items-center gap-2 px-4 min-h-[44px] text-base font-medium border-b-[3px] transition-colors',
              active ? 'border-blue-700 text-blue-800' : 'border-transparent text-gray-700 hover:text-gray-900 hover:border-gray-400',
            ].join(' ')}
          >
            {t.icon}{t.label}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idBase, id, children }: { idBase: string; id: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${idBase}-panel-${id}`} aria-labelledby={`${idBase}-tab-${id}`} tabIndex={0} className="outline-none">
      {children}
    </div>
  );
}

/** A figure with a caption, e.g. "Students 32". */
export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  const id = useId();
  return (
    <div className="card flex flex-wrap items-start gap-4" role="group" aria-labelledby={id}>
      {icon && <div className="shrink-0 rounded-xl bg-blue-50 text-blue-800 p-3" aria-hidden="true">{icon}</div>}
      {/* Under the icon when there is not enough room beside it. */}
      <div className="min-w-0 flex-1 basis-36">
        <p id={id} className="text-sm font-medium text-gray-700">{label}</p>
        <p className="text-2xl font-bold text-gray-900 tabular-nums">{value}</p>
        {hint && <p className="text-sm text-gray-700 mt-0.5">{hint}</p>}
      </div>
    </div>
  );
}
