import { cn } from '@/lib/utils';
import { tone as toneClasses, type Tone } from '@/lib/hud-tone';

const SIZES = {
  sm: 'text-[10px]',
  md: 'text-[11.5px]',
  lg: 'text-sm',
  xl: 'text-[15px]',
} as const;

/**
 * A numeric readout.
 *
 * Always mono and always tabular (via the `.font-mono` rule in globals.css), so
 * a value ticking 9 → 10 does not shove the label beside it sideways. That is
 * the whole reason this is a component and not a utility class: the tabular
 * behaviour is easy to forget and its absence only shows up in motion.
 */
export function MetricValue({
  children,
  tone = 'accent',
  size = 'md',
  className,
}: {
  children: React.ReactNode;
  tone?: Tone;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'font-mono font-semibold leading-none',
        SIZES[size],
        toneClasses(tone).text,
        className,
      )}
    >
      {children}
    </span>
  );
}
