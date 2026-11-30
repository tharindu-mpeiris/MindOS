import type { ReactNode } from 'react';
import { GridOverlay } from '@/components/atoms/grid-overlay';
import { ScanOverlay } from '@/components/atoms/scan-overlay';

/**
 * The Mission Control layout.
 *
 * Three columns on a wide screen — identity and signals on the left, the stage
 * in the middle, instruments on the right — collapsing to one below 1280px.
 * The page scrolls vertically when it does; only the header and pipeline rails
 * stay put.
 *
 * The accent is set on this element rather than on `:root`, which is what makes
 * a per-mission re-tint possible: every accented surface below reads the
 * variable from here.
 */
export function MissionControlShell({
  accent,
  header,
  left,
  stage,
  right,
  footer,
}: {
  accent: string;
  header: ReactNode;
  left: ReactNode;
  stage: ReactNode;
  right: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div
      className="relative flex min-h-dvh flex-col gap-4 overflow-hidden hud-ground p-4"
      style={toAccentStyle(accent)}
    >
      <GridOverlay />
      <ScanOverlay />

      <div className="relative">{header}</div>

      <div className="relative grid flex-1 gap-4 xl:grid-cols-[18rem_minmax(0,1fr)_22rem]">
        <div className="space-y-4">{left}</div>
        <div className="space-y-4">{stage}</div>
        <div className="space-y-4">{right}</div>
      </div>

      <div className="relative">{footer}</div>
    </div>
  );
}

/**
 * Converts the mission's hex accent into the HSL channels the tokens expect.
 *
 * The token is channels, not a finished colour, so that every tinted surface
 * can compose it with its own alpha. An invalid value yields no override and
 * the HUD keeps its default cyan rather than rendering with a broken variable.
 */
function toAccentStyle(hex: string): React.CSSProperties | undefined {
  const channels = hexToHslChannels(hex);

  return channels === null ? undefined : ({ '--accent-hsl': channels } as React.CSSProperties);
}

function hexToHslChannels(hex: string): string | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);

  if (match?.[1] === undefined) {
    return null;
  }

  const value = Number.parseInt(match[1], 16);

  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;

  if (delta === 0) {
    return `0 0% ${(lightness * 100).toFixed(0)}%`;
  }

  const saturation = delta / (1 - Math.abs(2 * lightness - 1));

  const hue =
    max === r
      ? ((g - b) / delta) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;

  const degrees = (hue * 60 + 360) % 360;

  return `${degrees.toFixed(0)} ${(saturation * 100).toFixed(0)}% ${(lightness * 100).toFixed(0)}%`;
}
