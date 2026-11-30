import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The mono micro-caption that titles every instrument panel and every readout.
 *
 * The source design repeated this exact declaration — mono stack, 9.5px,
 * semibold, 0.16em tracking, dimmed label colour — fourteen times. Getting it
 * wrong once would have been invisible in review and obvious on screen; here it
 * exists once.
 *
 * Renders as a `span` by default so it can sit inside flex rows without
 * disturbing baseline alignment; pass `as="div"` when it needs to own a line.
 */
export function MicroLabel({
  children,
  as: Tag = 'span',
  /** `sm` is the 9px variant used inside tight rows and the pipeline footer. */
  size = 'md',
  className,
}: {
  children: ReactNode;
  as?: 'span' | 'div' | 'h1' | 'h2' | 'h3';
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <Tag
      className={cn(
        'font-mono font-semibold uppercase leading-none tracking-[0.16em] text-hud-label/60',
        size === 'sm' ? 'text-[9px]' : 'text-[9.5px]',
        className,
      )}
    >
      {children}
    </Tag>
  );
}
