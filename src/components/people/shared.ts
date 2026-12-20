import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { formatDate, formatPhone, fullName, localISODate, normalizeName, phoneDigits } from '../../domain/text';
import type { Db, Student } from '../../domain/types';

/** Helpers shared by the People and Ledger screens. */

/** Name to show for a directory record (never an empty string). */
export function personName(s: Pick<Student, 'firstName' | 'lastName'>): string {
  return fullName(s) || '(no name)';
}

/**
 * A second detail to show beside a name, so two people who share a name can
 * be told apart: email, phone and city when known.
 */
export function personDetail(s: Student): string {
  const parts = [s.email, formatPhone(s.phone), s.city].filter(Boolean);
  if (parts.length > 0) return parts.join(' · ');
  if (s.dob) return `born ${formatDate(s.dob)}`;
  return 'no contact details on file';
}

/** True when every word of the search text is found in the person's name, email, phone or city. */
export function matchesPerson(s: Student, query: string): boolean {
  const words = normalizeName(query).split(' ').map(w => w.replace(/^[,;]+|[,;]+$/g, '')).filter(Boolean);
  if (words.length === 0) return true;
  const text = normalizeName([fullName(s), s.email, s.phone, formatPhone(s.phone), s.city ?? ''].join(' '));
  const digits = phoneDigits(s.phone);
  return words.every(word => {
    if (text.includes(word)) return true;
    const typedDigits = word.replace(/\D/g, '');
    return typedDigits.length >= 3 && typedDigits.length === word.replace(/[\s().+-]/g, '').length && digits.includes(typedDigits);
  });
}

/** A private copy of the database for trying an import without saving anything. */
export function copyDb(db: Db): Db {
  return typeof structuredClone === 'function' ? structuredClone(db) : JSON.parse(JSON.stringify(db)) as Db;
}

/** Read a chosen file as text. Rejects when the device cannot read it. */
export function readTextFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}

/** "schola-people-2025-09-02.csv" */
export function datedFileName(stem: string): string {
  return `${stem}-${localISODate()}.csv`;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * After a form fails validation, move the keyboard to the first field marked
 * invalid. Attach the returned ref to the <form>; call the function once the
 * error state has been set.
 */
export function useFocusFirstInvalid(): [RefObject<HTMLFormElement>, () => void] {
  const ref = useRef<HTMLFormElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (tick > 0) ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tick]);
  return [ref, useCallback(() => setTick(t => t + 1), [])];
}

/**
 * Move keyboard focus to an element after the next render. Used when the
 * control that had focus is about to disappear (a deleted row, a closed
 * dialog), so the keyboard is never left nowhere.
 */
export function useFocusRequest<T extends HTMLElement>(): [RefObject<T>, () => void] {
  const ref = useRef<T>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (tick > 0) ref.current?.focus();
  }, [tick]);
  return [ref, useCallback(() => setTick(t => t + 1), [])];
}
