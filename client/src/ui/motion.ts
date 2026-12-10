import type { Transition, Variants } from 'framer-motion';

/** The house spring: crisp, tactile, no wobble. Used by every button, highlight and drawer. */
export const SPRING: Transition = { type: 'spring', stiffness: 420, damping: 28 };

/** Softer spring for bars and readouts that track telemetry. */
export const SPRING_SOFT: Transition = { type: 'spring', stiffness: 140, damping: 24, mass: 0.9 };

/** One simulation tick on the server (orchestratorAgent TICK_MS) in seconds. */
export const TICK_S = 0.9;

/**
 * Variant labels every interactive control broadcasts to its children. Animated icons declare
 * `rest` / `hover` / `tap` variants and react to their parent button automatically.
 */
export const CONTROL_STATES = { initial: 'rest', animate: 'rest', whileHover: 'hover', whileTap: 'tap' } as const;

/** Shared variants for a button body: lift on hover, compress on press. */
export const pressVariants: Variants = {
  rest: { y: 0, scale: 1 },
  hover: { y: -1.5, scale: 1 },
  tap: { y: 0.5, scale: 0.965 },
};
