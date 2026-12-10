// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DemoGuide, GUIDE_KEY } from './DemoGuide';

describe('DemoGuide (DOM)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('shows three ordered steps in a labelled region on first visit', () => {
    render(<DemoGuide />);
    const region = screen.getByRole('region', { name: '3-step live demo guide' });
    expect(region).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText(/Drop Flood/)).toBeTruthy();
  });

  it('collapses to a pill, persists the choice, and keeps keyboard focus on the replacement control', () => {
    const { unmount } = render(<DemoGuide />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide 30-second demo guide' }));

    const pill = screen.getByRole('button', { name: /30-second demo guide/ });
    expect(document.activeElement).toBe(pill);
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    expect(localStorage.getItem(GUIDE_KEY)).toBe('1');
    expect(screen.queryByRole('region', { name: '3-step live demo guide' })).toBeNull();

    // A returning visitor starts collapsed.
    unmount();
    render(<DemoGuide />);
    expect(screen.getByRole('button', { name: /30-second demo guide/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /30-second demo guide/ }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hide 30-second demo guide' }));
    expect(localStorage.getItem(GUIDE_KEY)).toBe('0');
  });
});
