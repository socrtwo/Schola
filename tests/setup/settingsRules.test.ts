import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../src/core/defaults';
import type { CustomFieldDef } from '../../src/core/model';
import {
  hasErrors, keyFromLabel, validateCategories, validateCommunications, validateCustomField, validateMembership,
  validateNewAdmin, validateOfferingKinds, validateOrg, validatePolicy, validateRegistrationRules, validateSeries,
  validateSupabaseInput, validateTerm,
} from '../../src/core/settingsRules';

describe('settings rules', () => {
  const s = defaultSettings();

  it('school profile needs a name; email and website must look right', () => {
    expect(validateOrg({ name: '' })).toHaveProperty('name');
    expect(validateOrg({ name: 'Example Lifelong Learning', email: 'nope' })).toHaveProperty('email');
    expect(validateOrg({ name: 'X', website: 'example.org' })).toHaveProperty('website');
    expect(hasErrors(validateOrg({ name: 'X', email: 'office@example.org', website: 'https://example.org' }))).toBe(false);
  });

  it('terms: names and codes are unique, numbers within a year; dates in order', () => {
    const base = { name: 'Fall 2026', code: 'FA26', sequence: 1, startDate: '2026-09-14', endDate: '2026-12-18', registrationOpens: null, registrationCloses: null };
    expect(hasErrors(validateTerm(base))).toBe(false);
    const others = [{ name: 'fall 2026', code: 'fa26', sequence: 1 }];
    expect(Object.keys(validateTerm(base, others)).sort()).toEqual(['code', 'name', 'sequence']);
    const other = { name: 'Spring', code: 'X', sequence: 1 };
    expect(validateTerm(base, [{ ...other, startDate: '2027-02-01' }]).sequence).toMatch(/of the same year/);
    expect(validateTerm(base, [{ ...other, startDate: '2027-09-13' }])).toEqual({});
    expect(validateTerm(base, [other]).sequence).toMatch(/Enter the first day of both terms/);
    expect(validateTerm({ ...base, endDate: '2026-09-01' })).toHaveProperty('endDate');
    expect(validateTerm({ ...base, registrationOpens: '2026-09-01', registrationCloses: '2026-08-01' })).toHaveProperty('registrationCloses');
    expect(validateTerm({ ...base, startDate: '2026-02-30' })).toHaveProperty('startDate');
    expect(validateTerm({ ...base, code: 'F 26' })).toHaveProperty('code');
  });

  it('series: pattern, range, and no term parts for a school without terms', () => {
    const ok = { name: 'Courses', pattern: '{term.seq}{n:00}', start: 50, end: 60, perTerm: true };
    expect(hasErrors(validateSeries(ok, 'semesters-2'))).toBe(false);
    expect(validateSeries({ ...ok, pattern: '{term.seq}' }, 'semesters-2')).toHaveProperty('pattern');
    expect(validateSeries({ ...ok, end: 10 }, 'semesters-2')).toHaveProperty('end');
    const none = validateSeries(ok, 'none');
    expect(none).toHaveProperty('pattern');
    expect(none).toHaveProperty('perTerm');
    expect(hasErrors(validateSeries({ ...ok, pattern: 'ART-{n}', perTerm: false, end: null }, 'none'))).toBe(false);
  });

  it('registration: term deadlines need terms; numbers must be sensible', () => {
    expect(validateRegistrationRules({ ...s.registration, deadlineMode: 'term' }, 'none')).toHaveProperty('deadlineMode');
    expect(hasErrors(validateRegistrationRules({ ...s.registration, deadlineMode: 'term' }, 'semesters-2'))).toBe(false);
    expect(validateRegistrationRules({ ...s.registration, daysBeforeFirstSession: -1 }, 'none')).toHaveProperty('daysBeforeFirstSession');
    expect(validateRegistrationRules({ ...s.registration, lateFeeCents: 2.5 }, 'none')).toHaveProperty('lateFeeCents');
  });

  it('offering kinds and subjects', () => {
    expect(hasErrors(validateOfferingKinds(s.offeringKinds))).toBe(false);
    expect(validateOfferingKinds([])).toHaveProperty('list');
    expect(validateOfferingKinds([{ key: 'a', label: 'A', recurring: false }, { key: 'a', label: '', recurring: false }]))
      .toEqual({ '1.label': expect.any(String), '1.key': expect.any(String) });
    expect(validateCategories(['Arts', 'arts ', ''])).toEqual({ 1: expect.any(String), 2: expect.any(String) });
  });

  it('custom fields: keys, choices', () => {
    const def: CustomFieldDef = { key: 'shirt_size', label: 'Shirt size', entity: 'person', type: 'choice', options: ['S', 'M'], order: 1 };
    expect(hasErrors(validateCustomField(def, []))).toBe(false);
    expect(validateCustomField({ ...def, options: ['S'] }, [])).toHaveProperty('options');
    expect(validateCustomField(def, [{ ...def }])).toHaveProperty('key');
    expect(hasErrors(validateCustomField(def, [{ ...def, entity: 'offering' }]))).toBe(false);
    expect(validateCustomField({ ...def, key: '1abc' }, [])).toHaveProperty('key');
    expect(keyFromLabel('Emergency contact!')).toBe('emergency_contact');
    expect(keyFromLabel('Emergency contact', ['emergency_contact'])).toBe('emergency_contact_2');
    expect(keyFromLabel('2nd phone')).toBe('f_2nd_phone');
  });

  it('policies, membership, communications', () => {
    expect(Object.keys(validatePolicy({ title: '', body: '' })).sort()).toEqual(['body', 'title']);
    expect(validateMembership({ enabled: true, label: '', feeCents: 0 })).toHaveProperty('label');
    expect(validateCommunications({ ...s.communications, weeklyEmailTime: '25:00' })).toHaveProperty('weeklyEmailTime');
    expect(validateCommunications({ ...s.communications, replyTo: 'x' })).toHaveProperty('replyTo');
    expect(hasErrors(validateCommunications(s.communications))).toBe(false);
    expect(validateCommunications({ ...s.communications, printerEmail: 'x', dailyLimit: 0, remindDaysBefore: 15 })).toMatchObject({ printerEmail: expect.any(String), dailyLimit: expect.any(String), remindDaysBefore: expect.any(String) });
    expect(hasErrors(validateCommunications({ ...s.communications, printerEmail: 'print@example.org', dailyLimit: 100, remindDaysBefore: 1 }))).toBe(false);
  });

  it('supabase connection details and the first administrator', () => {
    expect(hasErrors(validateSupabaseInput('https://abcdefgh.supabase.co', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example'))).toBe(false);
    expect(validateSupabaseInput('abcdefgh.supabase.co', 'short')).toEqual({ url: expect.any(String), anonKey: expect.any(String) });
    expect(validateNewAdmin({ displayName: 'Pat Sample', email: 'pat@example.org', password: 'long enough', confirm: 'long enough' })).toEqual({});
    expect(validateNewAdmin({ displayName: '', email: 'x', password: 'short', confirm: '' })).toEqual({
      displayName: expect.any(String), email: expect.any(String), password: expect.any(String),
    });
    expect(validateNewAdmin({ displayName: 'P', email: 'p@example.org', password: 'long enough', confirm: 'different' })).toHaveProperty('confirm');
  });
});
