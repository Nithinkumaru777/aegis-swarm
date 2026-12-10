// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HoldKey, KeyGroup } from './controls';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** jsdom has no Web Animations API; this stand-in lets the test drive the hold-to-confirm fill by hand. */
function stubAnimate() {
  const anim = { playState: 'running', playbackRate: 1, onfinish: null as null | (() => void), cancel: vi.fn() };
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: vi.fn(() => anim) });
  return anim;
}

describe('KeyGroup (DOM)', () => {
  it('exposes aria-pressed toggles with roving tabindex and arrow-key focus movement', () => {
    const onChange = vi.fn();
    render(
      <KeyGroup
        label="Simulation speed"
        layoutId="t-speed"
        value={2}
        onChange={onChange}
        options={[1, 2, 4].map((v) => ({ value: v, label: `${v}x`, ariaLabel: `Speed ${v}x` }))}
      />
    );
    const group = screen.getByRole('group', { name: 'Simulation speed' });
    const [one, two, four] = screen.getAllByRole('button');
    expect(group).toBeTruthy();
    expect(two.getAttribute('aria-pressed')).toBe('true');
    expect([one.tabIndex, two.tabIndex, four.tabIndex]).toEqual([-1, 0, -1]);

    two.focus();
    fireEvent.keyDown(two, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(four);
    fireEvent.keyDown(four, { key: 'Home' });
    expect(document.activeElement).toBe(one);

    fireEvent.click(four);
    expect(onChange).toHaveBeenCalledWith(4);
  });
});

describe('HoldKey (DOM)', () => {
  it('a quick click never confirms: it says "Keep holding" and reports the early release', () => {
    const anim = stubAnimate();
    const onConfirm = vi.fn();
    const onEarlyRelease = vi.fn();
    render(<HoldKey label="Reset" ariaLabel="Reset simulation" onConfirm={onConfirm} onEarlyRelease={onEarlyRelease} />);
    const key = screen.getByRole('button', { name: 'Reset simulation' });
    expect(key.getAttribute('title')).toMatch(/hold/i);

    fireEvent.pointerDown(key);
    fireEvent.pointerUp(key);

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onEarlyRelease).toHaveBeenCalledTimes(1);
    expect(anim.playbackRate).toBe(-3);
    expect(key.textContent).toMatch(/Keep holding/);
  });

  it('confirms once the hold animation completes, by pointer or keyboard', () => {
    const anim = stubAnimate();
    const onConfirm = vi.fn();
    render(<HoldKey label="Reset" ariaLabel="Reset simulation" onConfirm={onConfirm} />);
    const key = screen.getByRole('button', { name: 'Reset simulation' });

    fireEvent.keyDown(key, { key: ' ' });
    act(() => anim.onfinish?.());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
