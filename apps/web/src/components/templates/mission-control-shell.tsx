import { cn } from '@/lib/utils';
import { GridOverlay } from '@/components/atoms/grid-overlay';
import { ScanOverlay } from '@/components/atoms/scan-overlay';

/**
 * Mission Control's layout. Slots only — this component knows nothing about
 * missions, so the arrangement can be reasoned about (and the columns retuned)
 * without touching a single organism.
 *
 * Three columns at desktop width: a narrow instrument rail, the mission itself,
 * and a telemetry rail. Below 1100px they stack, because three 250px columns of
 * dense mono type stop being readable long before they stop fitting.
 *
 * `accent` re-tints the entire HUD by re-declaring one custom property here.
 * Every accented surface reads `--accent-hsl` (see globals.css), so a mission's
 * colour is a single style declaration rather than a theme.
 */
export function MissionControlShell({
  header,
  left,
  center,
  right,
  footer,
  accent,
  className,
}: {
  header: React.ReactNode;
  left: React.ReactNode;
  center: React.ReactNode;
  right: React.ReactNode;
  footer: React.ReactNode;
  /** Hex accent from the mission, e.g. `#22d3ee`. */
  accent?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'hud-ground relative flex min-h-screen w-full flex-col gap-2.5 overflow-x-hidden p-3 font-sans text-hud-text',
        className,
      )}
      style={accentStyle(accent)}
    >
      <GridOverlay />
      <ScanOverlay />

      {header}

      <div
        className={cn(
          'relative z-[1] grid min-h-0 flex-1 gap-2.5',
          'grid-cols-1',
          'xl:grid-cols-[minmax(210px,250px)_minmax(0,1fr)_minmax(240px,290px)]',
        )}
      >
        <div className="flex min-h-0 flex-col gap-3">{left}</div>
        <div className="flex min-h-0 min-w-0 flex-col gap-3">{center}</div>
        <div className="flex min-h-0 flex-col gap-3">{right}</div>
      </div>

      {footer}
    </div>
  );
}

/**
 * Convert a hex accent into the HSL channels the token layer expects.
 *
 * Written as the single `--accent-hsl` triple, not three separate properties:
 * the token layer's tints are declared in `:root`, and a composed custom
 * property is substituted in the scope it is declared in — so overriding the
 * parts here would inherit an already-resolved value and change nothing.
 *
 * Returns nothing for an unparseable value so the CSS default (cyan) stands —
 * a mission with a corrupt accent should look wrong in one place, not render a
 * colourless HUD.
 */
function accentStyle(hex: string | undefined): React.CSSProperties | undefined {
  if (!hex) return undefined;
  const hsl = hexToHsl(hex);
  if (!hsl) return undefined;
  return {
    '--accent-hsl': `${hsl.h} ${hsl.s}% ${hsl.l}%`,
  } as React.CSSProperties;
}

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;

  const int = parseInt(match[1], 16);
  const r = ((int >> 16) & 255) / 255;
  const g = ((int >> 8) & 255) / 255;
  const b = (int & 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;

  if (delta === 0) return { h: 0, s: 0, l: Math.round(l * 100) };

  const s = delta / (1 - Math.abs(2 * l - 1));
  const h =
    max === r
      ? ((g - b) / delta) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;

  return {
    h: Math.round(((h * 60) + 360) % 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}
