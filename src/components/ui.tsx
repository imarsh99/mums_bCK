// Small shared pieces: the tablet marks, the sheet that rises for a question, the choice chips.

import { useEffect, useRef, type ReactNode } from 'react';
import type { PainBand } from '../lib/describe';
import type { MedShape, MedTone } from '../lib/types';

export const TONE: Record<MedTone, { solid: string; text: string; tint: string; label: string }> = {
  euc: { solid: 'bg-euc text-white', text: 'text-euc', tint: 'bg-euc-tint', label: 'Green' },
  plum: { solid: 'bg-plum text-white', text: 'text-plum', tint: 'bg-plum-tint', label: 'Plum' },
  harbour: { solid: 'bg-harbour text-white', text: 'text-harbour', tint: 'bg-harbour-tint', label: 'Blue' },
};

export const PAIN: Record<PainBand, { chip: string; bar: string }> = {
  low: { chip: 'border-good bg-good-tint text-good', bar: 'bg-good' },
  mid: { chip: 'border-warn bg-warn-tint text-warn', bar: 'bg-wattle' },
  high: { chip: 'border-crit bg-crit-tint text-crit', bar: 'bg-crit' },
};

export const SHAPE_LABEL: Record<MedShape, string> = {
  round: 'Round',
  oblong: 'Oblong',
  capsule: 'Capsule',
  diamond: 'Diamond',
};

/** A tablet drawn in the medicine's own shape, so each one can be told apart without relying on colour. */
export function Tablet({ shape, className = '' }: { shape: MedShape; className?: string }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      {shape === 'round' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M6.5 12h11" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {shape === 'oblong' && <rect x="2" y="7" width="20" height="10" rx="5" />}
      {shape === 'capsule' && (
        <>
          <rect x="2" y="7" width="20" height="10" rx="5" />
          <path d="M12 7h5a5 5 0 0 1 0 10h-5z" fill="#fff" fillOpacity="0.6" />
        </>
      )}
      {shape === 'diamond' && <rect x="5.5" y="5.5" width="13" height="13" rx="2.5" transform="rotate(45 12 12)" />}
    </svg>
  );
}

/** A panel that rises from the bottom of the screen to ask one thing. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink/50" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative max-h-[90%] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[max(2rem,env(safe-area-inset-bottom))] shadow-2xl outline-none sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-[1.3rem] leading-snug font-bold">{title}</h2>
          <button type="button" className="btn btn-line shrink-0" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

/** A row of chips to pick one answer from. Pressing the chosen one again clears it. */
export function Choice<T extends string | number | boolean>({
  legend,
  options,
  value,
  onChange,
  keepOne = false,
}: {
  legend: string;
  options: { value: T; label: string; icon?: ReactNode }[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  /** When true an answer can be changed but not cleared. */
  keepOne?: boolean;
}): ReactNode {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const chosen = value === o.value;
          return (
            <button
              key={String(o.value)}
              type="button"
              className="chip"
              aria-pressed={chosen}
              onClick={() => onChange(chosen && !keepOne ? undefined : o.value)}
            >
              {o.icon}
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function IconToday({ className = '' }: { className?: string }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

export function IconHistory({ className = '' }: { className?: string }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

export function IconLibrary({ className = '' }: { className?: string }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" />
      <path d="M12 6.5V19.5" />
    </svg>
  );
}

export function IconAbout({ className = '' }: { className?: string }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5c1-4 4-6 7.5-6s6.500 2 7.5 6" />
    </svg>
  );
}
