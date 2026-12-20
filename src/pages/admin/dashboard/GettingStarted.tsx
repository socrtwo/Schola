/** Shown instead of empty figures while there are no terms or offerings yet. */
import { Link } from 'react-router-dom';
import type { Permission } from '../../../core/roles';
import { usePermissions } from '../../../core/react';

interface Step { title: string; text: string; to: string; action: string; permission: Permission }

const STEPS: Step[] = [
  {
    title: 'Run the setup',
    text: 'Enter your school’s name and address, how the year is divided into terms, and how registration works.',
    to: '/setup', action: 'Open the setup', permission: 'settings.manage',
  },
  {
    title: 'Add your terms and numbering',
    text: 'Add the current term (for example Fall 2026) and, if you number offerings, the number series.',
    to: '/admin/terms', action: 'Open Terms & numbering', permission: 'terms.edit',
  },
  {
    title: 'Add your offerings',
    text: 'Add each lecture, workshop, course or trip with its dates, fee and number of places.',
    to: '/admin/offerings', action: 'Open Offerings', permission: 'offerings.edit',
  },
];

export function GettingStarted({ setupDone }: { setupDone: boolean }) {
  const perms = usePermissions();
  const steps = STEPS.filter(s => perms.has(s.permission) && !(s.to === '/setup' && setupDone));
  return (
    <section className="card" aria-labelledby="getting-started">
      <h2 id="getting-started" className="text-xl font-bold text-gray-900">Getting started</h2>
      <p className="text-base text-gray-800 mt-1 max-w-3xl">
        There are no terms or offerings yet, so there are no figures to show. These steps set Schola up; come back
        to this page at any time.
      </p>
      {steps.length === 0 ? (
        <p className="text-base text-gray-800 mt-3">An administrator or the program chair needs to add the first term and offerings.</p>
      ) : (
        <ol className="mt-4 space-y-4">
          {steps.map((step, i) => (
            <li key={step.to} className="flex items-start gap-4">
              <span className="shrink-0 w-9 h-9 rounded-full bg-schola-navy text-white font-bold flex items-center justify-center" aria-hidden="true">{i + 1}</span>
              <div className="min-w-0">
                <p className="text-lg font-semibold text-gray-900"><span className="sr-only">Step {i + 1}: </span>{step.title}</p>
                <p className="text-base text-gray-800 max-w-2xl">{step.text}</p>
                <Link to={step.to} className={`${i === 0 ? 'btn-primary' : 'btn-secondary'} mt-2`}>{step.action}</Link>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
