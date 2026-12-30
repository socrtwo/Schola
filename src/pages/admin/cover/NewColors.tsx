/** The whole cover in other colors with one press, for a school that keeps its design from term to term. */
import type { Palette } from '../../../core/catalog/templates';

export function NewColors({ choices, onChoose }: { choices: readonly Palette[]; onChoose: (p: Palette) => void }) {
  return (
    <section aria-label="New colors for the whole cover" className="card space-y-3">
      <h2 className="text-lg font-bold text-gray-900">New colors for the whole cover</h2>
      <p className="text-base text-gray-800">Front and back at once. Pictures and the logo keep their own colors. Undo brings the old ones back.</p>
      <div className="grid grid-cols-2 gap-2">
        {choices.map(p => (
          <button key={p.name} type="button" onClick={() => onChoose(p)} className="min-h-[44px] rounded-lg border border-gray-400 p-2 text-left text-base hover:border-blue-700 hover:bg-blue-50">
            <span className="flex h-6 overflow-hidden rounded border border-gray-300" aria-hidden="true">{[p.dark, p.main, p.accent, p.light].map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</span>
            <span className="block mt-1">{p.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
