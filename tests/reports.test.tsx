import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Reports from '../src/components/Reports';
import { courses, transactions } from '../src/data/sampleData';
import { saveRegistration } from '../src/utils/registrations';

/** The figure shown on the overview card with this label. */
function card(label: string): string {
  const title = screen.getByText(label, { selector: 'p' });
  return within(title.parentElement as HTMLElement).getAllByText(/^\$/)[0].textContent ?? '';
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('Reports reconcile with the ledger', () => {
  it('the demonstration ledger holds $2,280.00, of which $1,895.00 is course fees', () => {
    expect(sum(transactions.map(t => t.amount))).toBe(2280);
    expect(sum(transactions.filter(t => t.category === 'Course Fee').map(t => t.amount))).toBe(1895);
    // Every course fee is tied to a listed offering by id (version 1.3.x matched by title words and missed some).
    for (const t of transactions.filter(t => t.category === 'Course Fee')) {
      expect(courses.some(c => c.id === t.courseId), `${t.description} has no offering`).toBe(true);
    }
  });

  it('shows the whole ledger as Total received, and course fees as registration revenue', () => {
    render(<Reports />);
    expect(card('Total received')).toBe('$2280.00');
    expect(card('Registration revenue')).toBe('$1895.00');
  });

  it('adds a paper registration\'s payment once, to both figures', () => {
    const course = courses[0];
    expect(saveRegistration({
      mode: 'paper', studentName: 'Pat Example', email: 'pat@example.org', phone: '', courseIds: [course.id],
      expectedAmount: course.fee, amountEnclosed: 45, paymentMethod: 'check', checkNumber: '1001', confirmationSent: false,
    })).not.toBeNull();
    render(<Reports />);
    expect(card('Total received')).toBe('$2325.00');
    expect(card('Registration revenue')).toBe('$1940.00');
  });
});
