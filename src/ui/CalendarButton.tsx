/** Hands over the meetings of one or more classes as a calendar file, and says how to import it. */
import { CalendarPlus } from 'lucide-react';
import { calendarFile, meetingCount, type CalendarOffering } from '../core/calendar';
import type { ISODate } from '../core/model';
import { useSaveFile } from './download';

export const CALENDAR_TYPE = 'text/calendar;charset=utf-8';

export function CalendarButton({ offerings, name, fileName, timeZone, calledOff, from, label = 'Add to my calendar', className = 'btn-secondary' }: {
  offerings: readonly CalendarOffering[]; name: string; fileName: string; timeZone?: string | null; calledOff?: ReadonlySet<string>;
  /** Leaves out meetings before this day. */
  from?: ISODate;
  label?: string; className?: string;
}) {
  const saveFile = useSaveFile();
  const options = { name, timeZone, calledOff, from };
  if (!meetingCount(offerings, options)) return null;
  return (
    <button type="button" className={className} onClick={() => void saveFile(`${fileName}.ics`, calendarFile(offerings, options), CALENDAR_TYPE, {
      done: `Downloaded ${fileName}.ics. Import it into your calendar, or open it.`,
      failed: 'The calendar file could not be made on this device.',
    })}>
      <CalendarPlus className="w-5 h-5" aria-hidden="true" />{label}
    </button>
  );
}

const APPS: [string, string][] = [
  ['Google Calendar', 'On a computer, open calendar.google.com. Choose the gear, Settings, then Import & export. Choose the file and press Import. The Google app on a phone cannot import, but it shows the dates once they are in.'],
  ['Outlook on the web, Outlook.com', 'Open the calendar, choose Add calendar, then Upload from file. Choose the file and the calendar, and press Import.'],
  ['Outlook on a computer', 'File, Open & Export, Import/Export, then “Import an iCalendar (.ics) or vCalendar file”. The new Outlook for Windows has Add calendar, Upload from file instead, which Microsoft offers only for work and school accounts; with any other account use Outlook on the web.'],
  ['Thunderbird', 'Open the calendar, then the menu Events and Tasks, Import. Choose the file and the calendar.'],
  ['Apple Calendar on a Mac', 'File, Import. Choose the file and the calendar. With iCloud the dates reach the iPhone and iPad too.'],
];

/** Steps for each calendar program, closed until somebody wants them. */
export function CalendarHelp({ className = '' }: { className?: string }) {
  return (
    <details className={className}>
      <summary className="cursor-pointer font-semibold text-blue-800 underline min-h-[44px] flex items-center">How to put the calendar file into your calendar</summary>
      <dl className="mt-1 space-y-3">
        {APPS.map(([app, steps]) => <div key={app}><dt className="font-semibold text-gray-900">{app}</dt><dd className="text-gray-800">{steps}</dd></div>)}
      </dl>
      <p className="mt-3 text-gray-800">The file holds the dates as they are today. If a class is moved or called off later, your calendar does not change by itself.</p>
    </details>
  );
}
