import { Modal } from '../../../ui';

/** "N seconds" / "1 minute 30 seconds", for a countdown people read at a glance. */
export function formatRemaining(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(s / 60);
  const seconds = s % 60;
  const parts: string[] = [];
  if (minutes > 0) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
  if (seconds > 0 || minutes === 0) parts.push(`${seconds} ${seconds === 1 ? 'second' : 'seconds'}`);
  return parts.join(' ');
}

/**
 * A coarse version of the countdown for screen readers, so they are told
 * "within 1 minute / 50 seconds / ... / 10 seconds" instead of hearing every second.
 */
export function spokenRemaining(totalSeconds: number): string {
  const bucket = Math.max(10, Math.ceil(totalSeconds / 10) * 10);
  return formatRemaining(bucket);
}

interface Props {
  secondsLeft: number;
  onStay: () => void;
  onStartOver: () => void;
}

/**
 * Kiosk privacy: asked after a few minutes without input. If nobody answers
 * before the countdown ends, the form is cleared so the next visitor cannot
 * read what the last one typed.
 */
export function InactivityDialog({ secondsLeft, onStay, onStartOver }: Props) {
  return (
    <Modal
      title="Are you still there?"
      onClose={onStay}
      footer={
        <>
          <button type="button" className="btn-xl-secondary" onClick={onStartOver}>Start over</button>
          <button type="button" className="btn-xl-primary" onClick={onStay} data-autofocus>I'm still here</button>
        </>
      }
    >
      <p className="text-lg text-gray-900">
        To keep your details private, this form will be cleared in{' '}
        <strong className="tabular-nums whitespace-nowrap">{formatRemaining(secondsLeft)}</strong>{' '}
        unless you tell us you are still here.
      </p>
      <p className="mt-3 text-base text-gray-800">Nothing has been saved yet.</p>
      <p className="sr-only" role="status">
        This form will be cleared within {spokenRemaining(secondsLeft)} unless you choose “I'm still here”.
      </p>
    </Modal>
  );
}
