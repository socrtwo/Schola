import { Link } from 'react-router-dom';
import { ChevronRight, ClipboardList, GraduationCap } from 'lucide-react';
import type { Settings } from '../../domain/types';
import { Notice } from '../../ui';
import { ChecklistItem, StepHeading } from './layout';

interface Props {
  isPaper: boolean;
  settings: Settings;
  /** How many classes are open for registration. With none there is nothing to register for. */
  classesOpen: number;
  /** The form was wiped because the kiosk was left unattended. */
  clearedForPrivacy: boolean;
  onStart: () => void;
}

export function WelcomeStep({ isPaper, settings, classesOpen, clearedForPrivacy, onStart }: Props) {
  const orgName = settings.orgName.trim();
  const term = settings.termLabel.trim();
  const phone = settings.helpPhone.trim();
  const Icon = isPaper ? ClipboardList : GraduationCap;

  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 sm:p-12 text-center">
      {clearedForPrivacy && (
        <div className="mb-8 text-left" role="status">
          <Notice tone="info" title="The form was cleared">
            Nobody touched this screen for a few minutes, so everything that had been typed was erased to keep it
            private. Nothing was saved. Please start again when you are ready.
          </Notice>
        </div>
      )}

      <div className="w-20 h-20 mx-auto bg-blue-100 rounded-full flex items-center justify-center" aria-hidden="true">
        <Icon className="w-10 h-10 text-blue-800" />
      </div>
      <StepHeading describedByProgress={false} className="mt-6">
        {isPaper ? 'Enter a paper registration form' : orgName ? `Welcome to ${orgName}` : 'Welcome'}
      </StepHeading>
      {!isPaper && term && <p className="mt-3 text-xl font-semibold text-gray-900">Registration for {term}</p>}
      <p className="mt-4 text-lg sm:text-xl text-gray-800 max-w-xl mx-auto">
        {isPaper
          ? 'Type in the details from a form that was mailed or handed in, tick the classes marked on it, then record the payment that came with it.'
          : 'Registering for a class takes just a few minutes. We will ask for your name, how to reach you, and which classes you would like to take.'}
      </p>

      <ul className="mt-8 text-left max-w-lg mx-auto space-y-3">
        {isPaper ? (
          <>
            <ChecklistItem>Only the first name, last name and at least one class are required. Leave blank whatever the form leaves blank.</ChecklistItem>
            <ChecklistItem>If someone with the same name is already in the directory, you will be asked whether this is the same person.</ChecklistItem>
            <ChecklistItem>Before anything is saved you will see the fees, the amount enclosed, and the balance due or overpayment.</ChecklistItem>
            <ChecklistItem>After saving you can print, email or text a confirmation.</ChecklistItem>
          </>
        ) : (
          <>
            <ChecklistItem>You can go back to any step at any time.</ChecklistItem>
            <ChecklistItem>You do not pay on this screen. Payment is arranged with our staff afterwards.</ChecklistItem>
            {phone && <ChecklistItem>If you get stuck, call us at <strong className="whitespace-nowrap">{phone}</strong>.</ChecklistItem>}
            <ChecklistItem>For your privacy, the form clears itself if it is left untouched for a few minutes.</ChecklistItem>
          </>
        )}
      </ul>

      {classesOpen === 0 ? (
        <div className="mt-10 text-left max-w-lg mx-auto">
          <Notice tone="warning" title="No classes are open for registration right now">
            {isPaper ? (
              <>
                There are no active offerings to register anyone for. Add them (or bring them back from the archive)
                on the <Link to="/offerings" className="font-semibold underline">Offerings</Link> page, then return here.
              </>
            ) : phone
              ? <>Please call us at <strong className="whitespace-nowrap">{phone}</strong> or ask a member of staff.</>
              : 'Please ask a member of staff.'}
          </Notice>
        </div>
      ) : (
        <div className="mt-10">
          <button type="button" onClick={onStart} className="btn-xl-primary w-full sm:w-auto">
            {isPaper ? 'Begin entry' : 'Start registration'}
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
