import React from 'react';
import { cx } from './controls';

interface PanelProps {
  /** Accessible name of the landmark region. */
  label: string;
  /** Route-number plate, e.g. "01". */
  plate: string;
  title: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Header strip colour: signal white (default), ink, or hazard tape. */
  variant?: 'paper' | 'ink' | 'hazard';
  as?: 'section' | 'div';
}

/**
 * Signage panel: a 3px ink cap rule, a square route-number plate, a heavy uppercase title,
 * and mono meta. Panels sit on concrete with a hard 4px ink offset shadow like mounted plates.
 */
export function Panel({ label, plate, title, meta, actions, children, className, bodyClassName, variant = 'paper', as = 'section' }: PanelProps) {
  const Tag = as;
  const dark = variant === 'ink';
  return (
    <Tag
      aria-label={label}
      className={cx('relative flex flex-col border-[1.5px] border-ink bg-panel shadow-[4px_4px_0_0_var(--color-ink)]', className)}
    >
      {variant === 'hazard' && <div aria-hidden="true" className="hazard-tape h-2 border-b-[1.5px] border-ink [--tape-size:6px]" />}
      <div
        className={cx(
          'flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1.5 border-b-[1.5px] border-ink py-1.5 pl-1.5 pr-3',
          dark ? 'on-dark bg-ink text-panel' : 'bg-panel text-ink'
        )}
      >
        <span
          className={cx(
            'grid h-9 min-w-9 place-items-center px-1.5 font-mono text-[15px] font-bold leading-none tnum',
            dark ? 'bg-yellow text-ink' : 'bg-ink text-panel'
          )}
        >
          {plate}
        </span>
        <h2 className="text-[15px] leading-none font-black tracking-[-0.01em] uppercase">{title}</h2>
        {meta && <div className={cx('font-mono text-[11px] uppercase tracking-[0.04em]', dark ? 'text-panel/80' : 'text-ink-2')}>{meta}</div>}
        {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className={cx('min-h-0 flex-1', bodyClassName)}>{children}</div>
    </Tag>
  );
}

/** Small uppercase field label used across the console. */
export function Label({ children, className, htmlFor, id }: { children: React.ReactNode; className?: string; htmlFor?: string; id?: string }) {
  const cls = cx('block font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-2', className);
  return htmlFor ? (
    <label htmlFor={htmlFor} id={id} className={cls}>
      {children}
    </label>
  ) : (
    <span id={id} className={cls}>
      {children}
    </span>
  );
}

/** Transit-style line bullet: a filled circle with a 1–2 character code. */
export function Bullet({ code, tone = 'ink', className, title }: { code: string; tone?: 'ink' | 'yellow' | 'blue' | 'red' | 'green' | 'paper'; className?: string; title?: string }) {
  const cls = {
    ink: 'bg-ink text-yellow',
    yellow: 'bg-yellow text-ink',
    blue: 'bg-blue text-panel',
    red: 'bg-red text-panel',
    green: 'bg-green text-panel',
    paper: 'bg-panel text-ink ring-[1.5px] ring-ink ring-inset',
  }[tone];
  return (
    <span title={title} className={cx('inline-grid size-7 shrink-0 place-items-center rounded-full font-mono text-[10.5px] font-bold leading-none tracking-tight', cls, className)}>
      {code}
    </span>
  );
}
