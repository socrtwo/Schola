/** A wide table turns into cards where it does not fit, and back (src/ui/TableBox.tsx). */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TableBox } from '../../src/ui';

// jsdom lays nothing out, so the test says how wide things are.
let room = 0;
let tableWidth = 0;
let resized: (() => void)[] = [];

beforeEach(() => {
  resized = [];
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => tableWidth);
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly done: () => void) {}
    observe() { resized.push(this.done); }
    disconnect() { resized = resized.filter(f => f !== this.done); }
    unobserve() {}
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function People({ names, total = false }: { names: string[]; total?: boolean }) {
  return (
    <TableBox className="card p-0" data-testid="box">
      <table>
        <thead><tr><th>Received</th><th>Name</th><th>Fee<span className="sr-only"> in dollars</span></th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {names.map(n => <tr key={n}><td>May 1</td><td data-main>{n}</td><td>$10</td><td><button type="button">Edit</button></td></tr>)}
        </tbody>
        {total && <tfoot><tr><td colSpan={2}>Total</td><td>$20</td><td /></tr></tfoot>}
      </table>
    </TableBox>
  );
}
const stacked = () => screen.getByTestId('box').hasAttribute('data-stacked');
const cellOf = (text: string) => screen.getByText(text).closest('td')!;
const resizeTo = async (px: number) => { room = px; await act(async () => { resized.forEach(f => f()); await new Promise(r => requestAnimationFrame(r)); }); };

describe('a table that may be too wide', () => {
  it('stays a table where it fits', () => {
    room = 900; tableWidth = 900;
    render(<People names={['Ann']} />);
    expect(stacked()).toBe(false);
    expect(cellOf('Ann')).not.toHaveAttribute('data-label');
  });

  it('becomes cards where it does not: the name first, the others with their column heading', () => {
    room = 360; tableWidth = 900;
    render(<People names={['Ann']} />);
    expect(stacked()).toBe(true);
    expect(cellOf('Ann')).toHaveAttribute('data-cell', 'main');
    expect(cellOf('Ann')).not.toHaveAttribute('data-label');
    expect(cellOf('May 1')).toHaveAttribute('data-label', 'Received');
    // Only what is shown of the heading.
    expect(cellOf('$10')).toHaveAttribute('data-label', 'Fee');
    // The buttons' column has a heading for screen readers only, so the buttons stand alone.
    expect(cellOf('Edit')).toHaveAttribute('data-cell', 'wide');
    expect(cellOf('Edit')).not.toHaveAttribute('data-label');
    // It is still a table for a screen reader.
    expect(screen.getByRole('table')).toHaveAttribute('role', 'table');
  });

  it('labels the figures of a totals row by their own column', () => {
    room = 360; tableWidth = 900;
    render(<People names={['Ann']} total />);
    expect(cellOf('Total')).toHaveAttribute('data-cell', 'main');
    expect(cellOf('$20')).toHaveAttribute('data-label', 'Fee');
  });

  it('describes rows that arrive later', async () => {
    room = 360; tableWidth = 900;
    const { rerender } = render(<People names={['Ann']} />);
    rerender(<People names={['Ann', 'Bob']} />);
    await waitFor(() => expect(cellOf('Bob')).toHaveAttribute('data-cell', 'main'));
  });

  it('turns into cards when rows that arrive later make it too wide', async () => {
    room = 600; tableWidth = 500;
    const { rerender } = render(<People names={['Ann']} />);
    expect(stacked()).toBe(false);
    tableWidth = 700;
    rerender(<People names={['Ann', 'Somebody with a very long name']} />);
    await waitFor(() => expect(stacked()).toBe(true));
  });

  it('is a table again once there is room, for example when a tablet is turned', async () => {
    room = 700; tableWidth = 900;
    render(<People names={['Ann']} />);
    expect(stacked()).toBe(true);
    await resizeTo(800);
    expect(stacked()).toBe(true);
    await resizeTo(1000);
    expect(stacked()).toBe(false);
  });

  it('leaves everything as it is while it is not shown', () => {
    room = 0; tableWidth = 0;
    render(<People names={['Ann']} />);
    expect(stacked()).toBe(false);
  });
});
