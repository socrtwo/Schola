import { Link } from 'react-router-dom';

const STEPS: { title: string; text: string; to: string; action: string }[] = [
  {
    title: 'Add your classes',
    text: 'On Offerings, add each class with its fee and the number of seats.',
    to: '/offerings', action: 'Open Offerings',
  },
  {
    title: 'Add or import people',
    text: 'On Students, add people one at a time or import a list from a spreadsheet. You can also skip this step: registering someone adds them to the directory.',
    to: '/students', action: 'Open Students',
  },
  {
    title: 'Register someone',
    text: 'Enter a paper registration form: who it is, which classes, and any money enclosed.',
    to: '/register?mode=paper', action: 'Register someone (paper form)',
  },
  {
    title: 'Set your organisation’s details',
    text: 'In Settings, enter the name, phone number and mailing address that appear on forms and printed reports.',
    to: '/settings', action: 'Open Settings',
  },
  {
    title: 'Keep a backup, or bring one in',
    text: 'Everything is stored on this device only. On Data & Backup you can save a backup file to keep somewhere safe, or restore a backup made on another device.',
    to: '/data', action: 'Open Data & Backup',
  },
];

/**
 * Shown in place of the figures while the database has nothing in it, so the
 * page never shows a row of zeros or an empty chart.
 */
export function GettingStarted() {
  return (
    <section className="card" aria-labelledby="getting-started-heading">
      <h2 id="getting-started-heading" className="text-xl font-bold text-gray-900">Getting started</h2>
      <p className="text-base text-gray-800 mt-1 max-w-3xl">
        There are no records yet, so there are no figures to show. These first steps set Schola up; you can do them
        in any order and come back to this page at any time.
      </p>
      <ol className="mt-4 space-y-4">
        {STEPS.map((step, i) => (
          <li key={step.to} className="flex items-start gap-4">
            <span className="shrink-0 w-9 h-9 rounded-full bg-schola-navy text-white font-bold flex items-center justify-center" aria-hidden="true">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-lg font-semibold text-gray-900">
                <span className="sr-only">Step {i + 1}: </span>{step.title}
              </p>
              <p className="text-base text-gray-800 max-w-2xl">{step.text}</p>
              <Link to={step.to} className={`${i === 0 ? 'btn-primary' : 'btn-secondary'} mt-2`}>{step.action}</Link>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
