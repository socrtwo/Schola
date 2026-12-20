import { useId } from 'react';
import { plural } from './shared';

/** More than this many are summarised, so a badly broken file cannot freeze the window. */
const MAX_LISTED = 200;

/**
 * The problems an importer found, one line per row of the file, in the order
 * they appear in the file. The list scrolls when it is long.
 */
export function ImportProblems({ problems }: { problems: string[] }) {
  const id = useId();
  if (problems.length === 0) return null;
  return (
    <div className="mt-3">
      <h4 id={id} className="text-base font-semibold text-gray-900">
        {plural(problems.length, 'problem')} found in the file
      </h4>
      <ul
        aria-labelledby={id}
        tabIndex={0}
        className="mt-1 max-h-56 overflow-y-auto list-disc rounded-lg border border-gray-300 py-2 pl-8 pr-3 text-base text-gray-900"
      >
        {problems.slice(0, MAX_LISTED).map((p, i) => <li key={i}>{p}</li>)}
      </ul>
      {problems.length > MAX_LISTED && (
        <p className="mt-1 text-base text-gray-800">
          …and {problems.length - MAX_LISTED} more. Correct the file and choose it again to see the rest.
        </p>
      )}
    </div>
  );
}
