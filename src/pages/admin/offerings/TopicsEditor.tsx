/** What each meeting is about, for a course with another subject or speaker every time. */
import { useState } from 'react';
import type { MeetingTopic, Schedule } from '../../../core/model';
import { sessionDates } from '../../../core/schedule';
import { TextAreaField, TextField } from '../../../ui';
import { dayAndDate } from './ScheduleEditor';

const MOST = 60;

export function TopicsEditor({ schedule, topics, onChange }: { schedule: Schedule | null; topics: MeetingTopic[]; onChange: (next: MeetingTopic[]) => void }) {
  const [open, setOpen] = useState(topics.length > 0);
  const dates = schedule ? sessionDates(schedule).slice(0, MOST) : [];
  if (dates.length < 2 && topics.length === 0) return null;
  const set = (date: string, patch: Partial<MeetingTopic>) => {
    const old = topics.find(t => t.date === date) ?? { date, title: '' };
    onChange([...topics.filter(t => t.date !== date), { ...old, ...patch }].sort((a, b) => a.date.localeCompare(b.date)));
  };
  const lost = topics.filter(t => (t.title.trim() || t.text?.trim() || t.speaker?.trim()) && !dates.includes(t.date));
  return (
    <fieldset className="border border-gray-300 rounded-xl p-4 space-y-4">
      <legend className="px-1 text-base font-semibold text-gray-900">Topics of the meetings</legend>
      {!open ? (
        <>
          <p className="text-base text-gray-800">For a course with another subject or another speaker at each meeting. The catalog then prints a line for each date.</p>
          <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>Write down the topics</button>
        </>
      ) : (
        <ol className="space-y-4">
          {dates.map((d, i) => {
            const t = topics.find(x => x.date === d);
            return (
              <li key={d} className="rounded-lg border border-gray-200 p-3" role="group" aria-label={`Meeting ${i + 1}, ${dayAndDate(d)}`}>
                <p className="font-semibold text-base">{i + 1}. {dayAndDate(d)}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
                  <TextField label="Topic" optional value={t?.title ?? ''} onChange={e => set(d, { title: e.target.value })} autoComplete="off" />
                  <TextField label="Speaker" optional value={t?.speaker ?? ''} onChange={e => set(d, { speaker: e.target.value })} autoComplete="off" />
                  <TextAreaField className="sm:col-span-2" label="A few words about it" optional rows={2} value={t?.text ?? ''} onChange={e => set(d, { text: e.target.value })} />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {lost.length > 0 && schedule && (
        <div role="alert" className="text-base text-amber-900">
          <p className="font-semibold">Written for dates on which it no longer meets. These go when you save:</p>
          <ul className="list-disc list-inside">{lost.map(t => <li key={t.date}>{dayAndDate(t.date)}: {t.title || t.speaker || t.text}</li>)}</ul>
        </div>
      )}
    </fieldset>
  );
}
