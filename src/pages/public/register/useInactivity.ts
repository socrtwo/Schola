import { useCallback, useEffect, useRef, useState } from 'react';

/*
 * Privacy timings for a shared tablet or kiosk (public registration only),
 * adapted from the earlier rewrite. They are constants so that tests can
 * drive them with fake timers.
 */

/** Quiet time on a form step before the "Are you still there?" question appears. */
export const IDLE_WARNING_MS = 4 * 60 * 1000;
/** How long the question waits for an answer before the form is cleared. */
export const IDLE_COUNTDOWN_MS = 60 * 1000;
/** How long the confirmation screen stays up without input before going back to the start. */
export const SUCCESS_RETURN_MS = 3 * 60 * 1000;

/**
 * Input that counts as "someone is still here". `input` covers text that
 * arrives without key presses (dictation, autofill, an on-screen keyboard);
 * `scroll` covers reading down a long list.
 */
const ACTIVITY_EVENTS = ['keydown', 'input', 'pointerdown', 'pointermove', 'wheel', 'touchstart', 'scroll'] as const;

interface Options {
  /** Watch for inactivity. When false nothing runs and nothing is shown. */
  active: boolean;
  /** Quiet time allowed before the countdown starts. 0 starts the countdown straight away. */
  quietMs: number;
  /** Length of the visible countdown. */
  countdownMs: number;
  /**
   * While the countdown is showing: true = any input starts it again;
   * false = only an explicit `stay()` does (a question that needs an answer).
   */
  inputRestartsCountdown?: boolean;
  /** Called once when the countdown reaches zero. */
  onExpire: () => void;
}

/**
 * Counts down to `onExpire` when nobody touches the keyboard or the screen.
 * Returns the whole seconds left while the countdown is visible (otherwise
 * null) and `stay()`, which starts the wait again.
 */
export function useInactivityCountdown({ active, quietMs, countdownMs, inputRestartsCountdown = false, onExpire }: Options): {
  secondsLeft: number | null;
  stay: () => void;
} {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const expire = useRef(onExpire);
  expire.current = onExpire;
  const restartRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!active) {
      setSecondsLeft(null);
      return;
    }
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let counting = false;
    let deadline = 0;
    let lastRestart = 0;

    const stop = () => {
      if (quietTimer !== undefined) clearTimeout(quietTimer);
      if (ticker !== undefined) clearInterval(ticker);
      quietTimer = undefined;
      ticker = undefined;
      counting = false;
    };
    const beginCountdown = () => {
      stop();
      counting = true;
      // Measured against the clock, so a throttled background tab still expires on time.
      deadline = Date.now() + countdownMs;
      setSecondsLeft(Math.ceil(countdownMs / 1000));
      ticker = setInterval(() => {
        const left = deadline - Date.now();
        if (left <= 0) {
          stop();
          setSecondsLeft(null);
          expire.current();
        } else {
          setSecondsLeft(Math.ceil(left / 1000));
        }
      }, 1000);
    };
    const restart = () => {
      stop();
      lastRestart = Date.now();
      if (quietMs > 0) {
        setSecondsLeft(null);
        quietTimer = setTimeout(beginCountdown, quietMs);
      } else {
        beginCountdown();
      }
    };
    const onActivity = () => {
      if (counting && !inputRestartsCountdown) return;
      // Pointer movement fires constantly; once a second is precise enough.
      if (Date.now() - lastRestart < 1000) return;
      restart();
    };

    restartRef.current = restart;
    restart();
    for (const type of ACTIVITY_EVENTS) window.addEventListener(type, onActivity, { capture: true, passive: true });
    return () => {
      stop();
      restartRef.current = () => {};
      for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, onActivity, { capture: true });
    };
  }, [active, quietMs, countdownMs, inputRestartsCountdown]);

  const stay = useCallback(() => restartRef.current(), []);
  return { secondsLeft: active ? secondsLeft : null, stay };
}
