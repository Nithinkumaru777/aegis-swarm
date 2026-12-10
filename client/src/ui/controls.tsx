import React, { useEffect, useId, useRef, useState } from 'react';
import { m, type HTMLMotionProps } from 'framer-motion';
import { CONTROL_STATES, SPRING, SPRING_SOFT } from './motion';

/** Joins truthy class names. */
export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/* ====================================================================== */
/*  Key: a hardware key cap that travels down into an ink well            */
/* ====================================================================== */

export type KeyTone = 'paper' | 'ink' | 'yellow' | 'red' | 'blue' | 'green';
type KeySize = 'sm' | 'md' | 'lg';

const CAP: Record<KeyTone, string> = {
  paper: 'bg-panel text-ink',
  ink: 'bg-ink text-panel',
  yellow: 'bg-yellow text-ink',
  red: 'bg-red text-panel',
  blue: 'bg-blue text-panel',
  green: 'bg-green text-panel',
};

const LED: Record<'yellow' | 'green' | 'red', string> = {
  yellow: 'bg-yellow shadow-[0_0_6px_var(--color-yellow)]',
  green: 'bg-green shadow-[0_0_6px_var(--color-green)]',
  red: 'bg-red shadow-[0_0_6px_var(--color-red)]',
};

const SIZE: Record<KeySize, string> = {
  sm: 'h-8 text-[11px] gap-1.5 px-2.5',
  md: 'h-10 text-[12px] gap-2 px-3.5',
  lg: 'h-12 text-[13px] gap-2.5 px-5',
};

export interface KeyProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  tone?: KeyTone;
  size?: KeySize;
  icon?: React.ReactNode;
  /** Latched (toggled-on) keys sit lower in the well and light their LED. */
  latched?: boolean;
  led?: 'yellow' | 'green' | 'red';
  capClassName?: string;
  /** Draw an ink line around the cap on hover / focus (Motion Index #065 border trace). */
  trace?: boolean;
  children?: React.ReactNode;
}

/**
 * Every control in the console. The cap rides 3px above an ink well; hover lifts it a hair,
 * press drives it home on a stiff spring. Child icons receive the rest / hover / tap variants.
 */
export const Key = React.forwardRef<HTMLButtonElement, KeyProps>(function Key(
  { tone = 'paper', size = 'md', icon, latched = false, led, disabled, className, capClassName, trace = false, children, type = 'button', ...rest },
  ref
) {
  const up = latched ? -1 : -3;
  return (
    <m.button
      ref={ref}
      type={type}
      disabled={disabled}
      {...(disabled ? { initial: 'rest', animate: 'rest' } : CONTROL_STATES)}
      className={cx(
        'group relative mt-[3px] inline-flex shrink-0 cursor-pointer select-none bg-ink p-0 align-top disabled:cursor-not-allowed',
        className
      )}
      {...rest}
    >
      <m.span
        variants={{ rest: { y: disabled ? -1 : up }, hover: { y: up - 1.5 }, tap: { y: 0 } }}
        transition={SPRING}
        className={cx(
          'relative inline-flex w-full items-center justify-center border-[1.5px] border-ink font-sans font-extrabold uppercase leading-none tracking-[0.04em] whitespace-nowrap',
          SIZE[size],
          CAP[tone],
          disabled && '!bg-concrete !text-ink-2 [background-image:repeating-linear-gradient(-45deg,transparent_0_5px,var(--color-rule)_5px_6px)]',
          capClassName
        )}
      >
        {trace && (
          <svg aria-hidden="true" className="pointer-events-none absolute -inset-[5px] h-[calc(100%+10px)] w-[calc(100%+10px)] overflow-visible">
            <rect
              x="1"
              y="1"
              style={{ width: 'calc(100% - 2px)', height: 'calc(100% - 2px)' }}
              pathLength={1}
              className="fill-none stroke-ink [stroke-dasharray:1] [stroke-dashoffset:1] transition-[stroke-dashoffset] duration-700 ease-[var(--ease-out)] group-hover:[stroke-dashoffset:0] group-focus-visible:[stroke-dashoffset:0]"
              strokeWidth={2}
            />
          </svg>
        )}
        {led && (
          <span
            aria-hidden="true"
            className={cx('absolute right-1 top-1 size-[5px] transition-[background-color,box-shadow] duration-150', latched ? LED[led] : 'bg-ink/25')}
          />
        )}
        {icon}
        {children}
      </m.span>
    </m.button>
  );
});

/* ====================================================================== */
/*  KeyGroup: toggle keys sharing one well, with a sliding indicator lamp */
/* ====================================================================== */

export interface KeyOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  ariaLabel?: string;
  title?: string;
  icon?: React.ReactNode;
}

interface KeyGroupProps<T extends string | number> {
  label: string;
  options: Array<KeyOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  className?: string;
  keyClassName?: string;
  tone?: KeyTone;
  /** Where the sliding lamp sits. */
  lamp?: 'top' | 'bottom';
}

/**
 * role="group" of aria-pressed keys. Arrow keys, Home and End move focus (roving tabindex);
 * Enter / Space press. The selected key latches down and a yellow lamp slides over it.
 */
export function KeyGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
  layoutId,
  className,
  keyClassName,
  tone = 'paper',
  lamp = 'top',
}: KeyGroupProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(0, options.findIndex((o) => o.value === value));

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const last = options.length - 1;
    const next =
      e.key === 'ArrowRight' ? (index + 1) % options.length
      : e.key === 'ArrowLeft' ? (index - 1 + options.length) % options.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    refs.current[next]?.focus();
  };

  return (
    <div role="group" aria-label={label} className={cx('flex flex-wrap items-end gap-x-px gap-y-1', className)}>
      {options.map((opt, i) => {
        const selected = opt.value === value;
        return (
          <div key={String(opt.value)} className="relative flex flex-col">
            {lamp === 'top' && (
              <span aria-hidden="true" className="relative mb-1 block h-[3px] bg-ink/15">
                {selected && <m.span layoutId={layoutId} className="absolute inset-0 bg-yellow shadow-[0_0_6px_var(--color-yellow)]" transition={SPRING} />}
              </span>
            )}
            <Key
              ref={(el) => {
                refs.current[i] = el;
              }}
              tone={selected ? 'ink' : tone}
              size="sm"
              latched={selected}
              aria-pressed={selected}
              aria-label={opt.ariaLabel}
              title={opt.title}
              tabIndex={i === activeIndex ? 0 : -1}
              onClick={() => onChange(opt.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
              icon={opt.icon}
              className={keyClassName}
              capClassName="tnum"
            >
              {opt.label}
            </Key>
            {lamp === 'bottom' && (
              <span aria-hidden="true" className="relative mt-1 block h-[3px] bg-ink/15">
                {selected && <m.span layoutId={layoutId} className="absolute inset-0 bg-yellow" transition={SPRING} />}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ====================================================================== */
/*  HoldKey: press and hold to confirm a destructive action               */
/* ====================================================================== */

interface HoldKeyProps {
  label: string;
  /** Accessible name; the hold instruction is appended automatically. */
  ariaLabel: string;
  icon?: React.ReactNode;
  holdMs?: number;
  onConfirm: () => void;
  /** Called when the key is let go before the hold completes, so a quick click never looks broken. */
  onEarlyRelease?: () => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Pointer or keyboard (Space / Enter) must be held for `holdMs`. Letting go early drains the
 * fill back three times faster — straight from Motion Index #064, rebuilt for React.
 */
export function HoldKey({ label, ariaLabel, icon, holdMs = 1100, onConfirm, onEarlyRelease, disabled, className }: HoldKeyProps) {
  const fill = useRef<HTMLSpanElement>(null);
  const anim = useRef<Animation | undefined>(undefined);
  const nudgeTimer = useRef<number | undefined>(undefined);
  const [holding, setHolding] = useState(false);
  const [nudge, setNudge] = useState(false);
  const hintId = useId();

  useEffect(() => () => window.clearTimeout(nudgeTimer.current), []);

  const start = () => {
    if (disabled || !fill.current || anim.current?.playState === 'running') return;
    setHolding(true);
    anim.current?.cancel();
    anim.current = fill.current.animate({ transform: ['scaleX(0)', 'scaleX(1)'] }, { duration: holdMs, easing: 'linear', fill: 'forwards' });
    anim.current.onfinish = () => {
      setHolding(false);
      onConfirm();
      window.setTimeout(() => anim.current?.cancel(), 380);
    };
  };

  const release = () => {
    const a = anim.current;
    setHolding(false);
    if (!a || a.playState !== 'running' || a.playbackRate < 0) return;
    a.onfinish = null;
    a.playbackRate = -3;
    setNudge(true);
    window.clearTimeout(nudgeTimer.current);
    nudgeTimer.current = window.setTimeout(() => setNudge(false), 1800);
    onEarlyRelease?.();
  };

  return (
    <Key
      tone="paper"
      size="md"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={hintId}
      title="Press and hold for about 1 second to confirm"
      onPointerDown={start}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onBlur={release}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') release();
      }}
      className={cx('touch-none', className)}
      capClassName="overflow-hidden"
      icon={
        <>
          <span ref={fill} aria-hidden="true" className="absolute inset-0 origin-left scale-x-0 bg-red" />
          <span className={cx('relative z-10 inline-flex items-center gap-2', holding && 'text-panel')}>{icon}</span>
        </>
      }
    >
      <span className={cx('relative z-10', holding && 'text-panel', nudge && !holding && 'text-red')}>{holding ? 'Hold…' : nudge ? 'Keep holding' : label}</span>
      <span id={hintId} className="sr-only">
        Press and hold to confirm
      </span>
    </Key>
  );
}

/* ====================================================================== */
/*  Bar: etched gauge whose fill springs to pct                           */
/* ====================================================================== */

export function Bar({
  pct,
  tone = 'ink',
  className,
  onDark = false,
}: {
  pct: number;
  tone?: 'ink' | 'yellow' | 'red' | 'green' | 'blue';
  className?: string;
  onDark?: boolean;
}) {
  const fill = { ink: 'bg-ink', yellow: 'bg-yellow', red: 'bg-red', green: 'bg-green', blue: 'bg-blue' }[tone];
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div aria-hidden="true" className={cx('relative h-2 w-full overflow-hidden', onDark ? 'bg-panel/15' : 'bg-ink/10', className)}>
      <m.div className={cx('absolute inset-y-0 left-0 w-full origin-left', fill)} initial={{ scaleX: 0 }} animate={{ scaleX: clamped / 100 }} transition={SPRING_SOFT} />
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `repeating-linear-gradient(90deg, transparent 0 calc(5% - 1.5px), var(--color-${onDark ? 'ink' : 'panel'}) calc(5% - 1.5px) 5%)`,
        }}
      />
    </div>
  );
}
