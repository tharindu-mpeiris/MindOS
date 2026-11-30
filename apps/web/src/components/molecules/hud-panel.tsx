import { cn } from '@/lib/utils';
import { CornerFrame, type Corner } from '@/components/atoms/corner-frame';
import { MicroLabel } from '@/components/atoms/micro-label';
import type { Tone } from '@/lib/hud-tone';

/**
 * An instrument panel. Every boxed surface in Mission Control is one of these.
 *
 * This is the single biggest de-duplication in the redesign: the source design
 * repeated the same chrome — gradient background, translucent border, 10px
 * radius, 8px backdrop blur, and two pseudo-element corner brackets — inline on
 * ten separate elements. A change to the panel treatment meant ten edits, and
 * the copies had already drifted (three different border alphas across panels
 * that were meant to match).
 *
 * The visual recipe lives in the `.hud-panel` / `.hud-rail` classes in
 * `globals.css`; this component owns the composition: title, trailing slot,
 * corners, and the relative positioning the brackets need.
 */
export function HudPanel({
  children,
  /** Mono micro-caption in the panel header. Omit for an untitled panel. */
  title,
  /** Right-aligned header slot — a count, a status light, a live readout. */
  trailing,
  /** `rail` is the wide horizontal treatment used by the header and footer. */
  variant = 'panel',
  corners = ['tl', 'br'],
  cornerTone = 'accent',
  /** Rails draw brighter, longer brackets than panels. */
  strongCorners = false,
  /** Turns off the default padding for panels that manage their own insets. */
  padded = true,
  /** Semantic element. A list of panels is usually `article`, not `div`. */
  as: Tag = 'div',
  className,
  ...rest
}: {
  children?: React.ReactNode;
  title?: React.ReactNode;
  trailing?: React.ReactNode;
  variant?: 'panel' | 'rail';
  corners?: Corner[];
  cornerTone?: Tone;
  strongCorners?: boolean;
  padded?: boolean;
  as?: 'div' | 'article' | 'section' | 'aside';
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  const isRail = variant === 'rail';

  return (
    <Tag
      className={cn(
        'relative min-w-0',
        isRail ? 'hud-rail' : 'hud-panel',
        padded && (isRail ? 'px-4 py-2.5' : 'px-3.5 py-3'),
        className,
      )}
      {...rest}
    >
      <CornerFrame
        corners={corners}
        tone={cornerTone}
        size={isRail ? 16 : 14}
        strong={strongCorners || isRail}
      />

      {(title || trailing) && (
        <div className="mb-2.5 flex items-baseline justify-between gap-2.5">
          {title ? <MicroLabel>{title}</MicroLabel> : <span />}
          {trailing}
        </div>
      )}

      {children}
    </Tag>
  );
}
