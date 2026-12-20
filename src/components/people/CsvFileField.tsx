import { useId, useState, type ReactNode } from 'react';
import { readTextFile } from './shared';

interface Props {
  label: string;
  help?: ReactNode;
  /** Called with the file's name and its text once it has been read. */
  onText: (fileName: string, text: string) => void;
  /** Called when the file could not be read at all. */
  onError: (message: string) => void;
}

/** Labelled "choose a CSV file" control used by the import dialogs. */
export function CsvFileField({ label, help, onText, onError }: Props) {
  const id = useId();
  const [reading, setReading] = useState(false);

  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setReading(true);
    try {
      onText(file.name, await readTextFile(file));
    } catch {
      onError(`“${file.name}” could not be read. Check that it is a CSV file saved on this device, then choose it again.`);
    } finally {
      setReading(false);
      // Allow the same file to be chosen again (for example after correcting it).
      input.value = '';
    }
  };

  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      {help && <div id={`${id}-help`} className="field-help">{help}</div>}
      <input
        id={id}
        type="file"
        accept=".csv,text/csv"
        onChange={onChange}
        aria-describedby={help ? `${id}-help` : undefined}
        data-autofocus
        className="block w-full text-base text-gray-900 rounded-lg border border-gray-500 bg-white
                   file:mr-3 file:min-h-[44px] file:px-4 file:py-2 file:border-0 file:border-r file:border-gray-500
                   file:bg-gray-100 file:text-gray-900 file:font-semibold file:cursor-pointer"
      />
      <p className="text-sm text-gray-700 mt-1" aria-live="polite">{reading ? 'Reading the file…' : ''}</p>
    </div>
  );
}
