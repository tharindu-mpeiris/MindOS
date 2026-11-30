'use client';

import {
  cloneElement,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';

type Side = 'top' | 'right' | 'bottom' | 'left';

const SIDE_CLASSES: Record<Side, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2',
};

interface TooltipProps {
  label: ReactNode;
  side?: Side;
  /** Delay before showing, so sweeping the cursor across a rail stays quiet. */
  delayMs?: number;
  children: ReactElement<{ 'aria-describedby'?: string }>;
  className?: string;
}

/**
 * Minimal tooltip. Deliberately not a Radix dependency — the workspace only
 * needs hover/focus labels for the icon rail, and this keeps the bundle lean.
 *
 * The label is the accessible description of the trigger; icon-only triggers
 * must still carry their own `aria-label` (see IconButton).
 */
export function Tooltip({
  label,
  side = 'right',
  delayMs = 350,
  children,
  className,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delayMs);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={hide}
    >
      {cloneElement(children, { 'aria-describedby': open ? id : undefined })}

      {open && (
        <span
          id={id}
          role="tooltip"
          className={cn(
            'glass glass-edge pointer-events-none absolute z-50 animate-fade-in whitespace-nowrap rounded-md border border-white/10 px-2.5 py-1.5 text-xs font-medium text-foreground',
            SIDE_CLASSES[side],
            className,
          )}
        >
          {label}
        </span>
      )}
    </span>
  );
}
