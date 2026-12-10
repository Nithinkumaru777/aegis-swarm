import { useEffect, useRef, useState } from 'react';
import { Key } from '../ui/controls';
import { IconClose } from '../ui/icons';

/** localStorage key that remembers whether the demo guide was collapsed. */
export const GUIDE_KEY = 'aegis-demo-guide-collapsed';
const GUIDE_STEPS: Array<{ title: string; body: string }> = [
  { title: 'Dispatch', body: 'Tap a One-Tap SOS, or type a plain-English command in 04 Mission Console.' },
  { title: 'Disrupt', body: 'Press "Drop Flood", then click on a moving vehicle\'s route: watch A* reroute it mid-transit.' },
  { title: 'Debrief', body: 'Press "AI Briefing" in the control deck for the multi-agent executive summary.' },
];

/** First-visit 3-step walkthrough. Collapses to a pill; the choice persists per browser. */
export function DemoGuide() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(GUIDE_KEY) !== '1';
    } catch {
      return true;
    }
  });
  // Keep keyboard focus on the control that replaces the one just pressed.
  const toggledRef = useRef(false);
  const swapRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (toggledRef.current) swapRef.current?.focus();
  }, [open]);
  const toggle = (next: boolean) => {
    toggledRef.current = true;
    setOpen(next);
    try {
      localStorage.setItem(GUIDE_KEY, next ? '0' : '1');
    } catch {
      // Storage blocked (private mode): the choice simply lasts for this page view.
    }
  };

  if (!open) {
    return (
      <Key ref={swapRef} tone="yellow" size="sm" onClick={() => toggle(true)} aria-expanded={false} aria-controls="demo-guide" icon={<span aria-hidden="true" className="font-mono">?</span>}>
        30-second demo guide
      </Key>
    );
  }

  return (
    <section id="demo-guide" aria-label="3-step live demo guide" className="border-[1.5px] border-ink bg-panel shadow-[4px_4px_0_0_var(--color-ink)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b-[1.5px] border-ink py-1.5 pl-1.5 pr-3">
        <span className="grid h-9 min-w-9 place-items-center bg-yellow px-1.5 font-mono text-[15px] font-bold leading-none text-ink">?</span>
        <h2 className="text-[15px] leading-none font-black tracking-[-0.01em] uppercase">Live demo · 30 seconds</h2>
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-ink-2">Three steps for first-time operators</span>
        <Key ref={swapRef} tone="paper" size="sm" className="ml-auto" onClick={() => toggle(false)} aria-expanded aria-controls="demo-guide" aria-label="Hide 30-second demo guide" icon={<IconClose />}>
          Hide
        </Key>
      </div>
      <ol className="grid grid-cols-1 gap-px bg-ink md:grid-cols-3">
        {GUIDE_STEPS.map((step, i) => (
          <li key={step.title} className="flex gap-3 bg-panel px-3.5 py-3">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center bg-ink font-mono text-[15px] font-bold text-yellow">
              {i + 1}
            </span>
            <p className="text-[13px] leading-snug">
              <span className="block font-black uppercase tracking-[0.02em]">
                <span className="sr-only">Step {i + 1}: </span>
                {step.title}
              </span>
              <span className="text-ink-2">{step.body}</span>
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
