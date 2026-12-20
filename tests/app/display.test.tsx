import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyDisplayPrefs, DISPLAY_KEY, HIGH_CONTRAST_CLASS, loadDisplayPrefs, saveDisplayPrefs,
} from '../../src/app/display';
import { DisplaySettingsButton } from '../../src/app/DisplaySettings';

const html = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  html.className = '';
});
afterEach(cleanup);

describe('display preferences', () => {
  it('defaults to standard text without high contrast, also when the stored value is damaged', () => {
    expect(loadDisplayPrefs()).toEqual({ textSize: 'standard', highContrast: false });
    localStorage.setItem(DISPLAY_KEY, '{not json');
    expect(loadDisplayPrefs()).toEqual({ textSize: 'standard', highContrast: false });
    localStorage.setItem(DISPLAY_KEY, JSON.stringify({ textSize: 'gigantic', highContrast: 'yes' }));
    expect(loadDisplayPrefs()).toEqual({ textSize: 'standard', highContrast: false });
  });

  it('remembers the choice on this device and applies it as classes on <html>', () => {
    expect(saveDisplayPrefs({ textSize: 'larger', highContrast: true })).toBe(true);
    expect(loadDisplayPrefs()).toEqual({ textSize: 'larger', highContrast: true });
    applyDisplayPrefs(loadDisplayPrefs());
    expect(html.classList.contains('schola-text-larger')).toBe(true);
    expect(html.classList.contains(HIGH_CONTRAST_CLASS)).toBe(true);
    applyDisplayPrefs({ textSize: 'standard', highContrast: false });
    expect(html.className).toBe('');
  });

  it('can be changed from the "Text size" dialog', () => {
    render(<DisplaySettingsButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Text size' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Largest' }));
    expect(html.classList.contains('schola-text-largest')).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /High contrast/ }));
    expect(html.classList.contains(HIGH_CONTRAST_CLASS)).toBe(true);
    expect(JSON.parse(localStorage.getItem(DISPLAY_KEY)!)).toEqual({ textSize: 'largest', highContrast: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Standard' }));
    expect(html.classList.contains('schola-text-largest')).toBe(false);
  });
});
