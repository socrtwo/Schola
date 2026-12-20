import { useEffect, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';

/** Sets the browser tab title, e.g. "People – Example Lifelong Learning". */
export function usePageTitle(title: string | null | undefined, schoolName: string | null | undefined): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const school = schoolName || 'Schola';
    document.title = title ? `${title} – ${school}` : school;
  }, [title, schoolName]);
}

/**
 * After moving to another page, start at its top and put keyboard focus on
 * the page content, so keyboard and screen-reader users do not have to pass
 * through the menu again. Not on the first page shown.
 */
export function useFocusMainOnNavigate(main: RefObject<HTMLElement | null>): void {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const el = main.current;
    if (!el) return;
    const root = globalThis.document?.scrollingElement;
    if (root) root.scrollTop = 0;
    el.focus({ preventScroll: true });
  }, [pathname, main]);
}

/** Moves keyboard focus to the page content (the skip link's action). */
export function focusMain(): void {
  const el = globalThis.document?.getElementById('main');
  el?.focus();
}
