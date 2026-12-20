/**
 * Query translation (src/storage/supabase/query.ts): which conditions go to
 * the server and how. The results are compared with applyQuery() against a
 * real PostgREST in tests/supabase/store-conformance.test.ts.
 */
import { describe, expect, it } from 'vitest';
import type { Offering, Person, Term } from '../../src/core/model';
import { TABLE_SPECS } from '../../src/storage/supabase/fields';
import { combinedFilter, literal, overrideFilter, planQuery } from '../../src/storage/supabase/query';

const terms = TABLE_SPECS.terms;
const people = TABLE_SPECS.people;
const offerings = TABLE_SPECS.offerings;

describe('Supabase query translation', () => {
  it('quotes every string inside PostgREST logic trees', () => {
    expect(literal('a,b(c).d:"e"\\')).toBe('"a,b(c).d:\\"e\\"\\\\"');
    expect(literal(3)).toBe('3');
    expect(literal(true)).toBe('true');
  });

  it('equality, null, in, ne', () => {
    expect(planQuery<Term>(terms, { where: { sequence: 2 } }).terms).toEqual(['sequence.eq.2']);
    expect(planQuery<Term>(terms, { where: { registrationCloses: null } }).terms).toEqual(['registration_closes.is.null']);
    expect(planQuery<Term>(terms, { where: { status: { in: ['open', 'closed'] } } }).terms)
      .toEqual(['status.in.("open","closed")']);
    expect(planQuery<Term>(terms, { where: { registrationCloses: { in: ['2026-01-01', null] } } }).terms)
      .toEqual(['or(registration_closes.in.("2026-01-01"),registration_closes.is.null)']);
    expect(planQuery<Term>(terms, { where: { status: { ne: 'open' } } }).terms)
      .toEqual(['or(status.neq."open",status.is.null)']);
    expect(planQuery<Term>(terms, { where: { registrationCloses: { ne: null } } }).terms)
      .toEqual(['registration_closes.not.is.null']);
  });

  it('ranges also fetch records that keep an odd value in extra (checked again by the store)', () => {
    expect(planQuery<Term>(terms, { where: { startDate: { gte: '2026-05-01', lte: '2026-12-31' } } }).terms)
      .toEqual(['or(and(start_date.gte."2026-05-01",start_date.lte."2026-12-31"),extra->start_date.not.is.null)']);
  });

  it('date-only bounds on timestamps behave like string comparison', () => {
    expect(planQuery<Person>(people, { where: { createdAt: { gte: '2026-01-01', lte: '2026-01-31' } } }).terms)
      .toEqual(['or(and(created_at.gte."2026-01-01T00:00:00.000Z",created_at.lt."2026-01-31T00:00:00.000Z"),extra->created_at.not.is.null)']);
  });

  it('an empty `in` matches nothing', () => {
    expect(planQuery<Term>(terms, { where: { status: { in: [] } } }).empty).toBe(true);
  });

  it('leaves jsonb fields, unknown fields and values that do not fit to the client', () => {
    expect(planQuery<Person>(people, { where: { contactPrefs: { email: true, sms: false, mail: false } } }).clientOnly).toBe(true);
    expect(planQuery<Person>(people, { where: { shoeSize: 9 } as never }).clientOnly).toBe(true);
    const odd = planQuery<Offering>(offerings, { where: { hostId: 'local-admin', capacity: 5 } });
    expect(odd.clientOnly).toBe(true);
    expect(odd.terms).toEqual(['capacity.eq.5']);
    expect(planQuery<Term>(terms, { where: { id: 'not-a-uuid' } }).clientOnly).toBe(true);
    expect(planQuery<Term>(TABLE_SPECS.settings as never, { where: { id: 'settings' } as never }).terms).toEqual(['id.eq."settings"']);
  });

  it('orders nulls first ascending and last descending; jsonb order is done on the client', () => {
    expect(planQuery<Term>(terms, { orderBy: [{ field: 'startDate' }, { field: 'sequence', dir: 'desc' }] }).order).toEqual([
      { column: 'start_date', ascending: true, nullsFirst: true },
      { column: 'sequence', ascending: false, nullsFirst: false },
    ]);
    expect(planQuery<Person>(people, { orderBy: [{ field: 'custom' }] }).order).toBeNull();
  });

  it('combines everything into one and-group, and builds the override probe', () => {
    const plan = planQuery<Term>(terms, { where: { status: 'open', sequence: { gte: 2 } }, orderBy: [{ field: 'name' }] });
    expect(combinedFilter(plan)).toBe('and(status.eq."open",or(sequence.gte.2,extra->sequence.not.is.null))');
    expect(plan.columns).toEqual(['status', 'sequence', 'name']);
    expect(overrideFilter(plan.columns)).toBe('extra->status.not.is.null,extra->sequence.not.is.null,extra->name.not.is.null');
    expect(combinedFilter(planQuery<Term>(terms, {}))).toBeNull();
  });
});
