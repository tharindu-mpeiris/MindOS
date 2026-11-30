import { cn } from '@/lib/utils';
import { toneColor, type Tone } from '@/lib/hud-tone';

/**
 * The MINDOS unit — a small chrome robot whose eyes and chest badge take the
 * mission's current tone.
 *
 * Drawn in CSS rather than shipped as an image so it re-tints with the accent
 * (an SVG would need a second copy per colour) and stays crisp at any density.
 * Decorative: the agent's real state is the text beside it, and this whole
 * subtree is hidden from assistive technology.
 */
export function AgentAvatar({
  tone = 'accent',
  className,
}: {
  tone?: Tone;
  className?: string;
}) {
  const glow = toneColor(tone, 0.85);

  return (
    <div
      aria-hidden
      className={cn('relative flex w-[60px] flex-none flex-col items-center', className)}
    >
      {/* Head */}
      <div className="relative h-[39px] w-[50px] rounded-[22px_22px_19px_19px] bg-gradient-to-br from-slate-50 via-slate-300 to-slate-400 shadow-[inset_0_-4px_8px_rgba(30,64,110,.35),0_5px_14px_-6px_rgba(0,0,0,.7)]">
        {/* Visor */}
        <div
          className="absolute inset-x-[5px] top-2 flex h-5 items-center justify-center gap-[7px] rounded-xl bg-gradient-to-b from-hud-deep to-hud-void"
          style={{ boxShadow: `inset 0 0 8px ${toneColor(tone, 0.35)}` }}
        >
          {[0, 1].map((eye) => (
            <span
              key={eye}
              className="h-2.5 w-2 animate-hud-blink rounded-full"
              style={{
                background: `radial-gradient(circle at 40% 35%, ${toneColor(tone, 0.55)}, ${toneColor(tone, 1)})`,
                boxShadow: `0 0 10px 2px ${glow}`,
              }}
            />
          ))}
        </div>
        {/* Ears */}
        <div className="absolute -left-1.5 top-3 h-[13px] w-2 rounded bg-gradient-to-b from-slate-200 to-slate-400" />
        <div className="absolute -right-1.5 top-3 h-[13px] w-2 rounded bg-gradient-to-b from-slate-200 to-slate-400" />
      </div>

      {/* Neck */}
      <div className="h-[5px] w-[7px] bg-gradient-to-b from-slate-300 to-slate-400" />

      {/* Torso */}
      <div className="relative flex h-7 w-[42px] items-center justify-center rounded-[11px_11px_8px_8px] bg-gradient-to-br from-slate-50 via-slate-300 to-slate-400 shadow-[0_6px_14px_-8px_rgba(0,0,0,.8)]">
        <span
          className="font-brand text-[9.5px] font-bold tracking-[0.06em]"
          style={{ color: toneColor(tone, 1), textShadow: `0 0 8px ${glow}` }}
        >
          AI
        </span>
        <span className="absolute -left-[7px] top-1 h-[19px] w-1.5 rounded bg-gradient-to-b from-slate-200 to-slate-400" />
        <span className="absolute -right-[7px] top-1 h-[19px] w-1.5 rounded bg-gradient-to-b from-slate-200 to-slate-400" />
      </div>
    </div>
  );
}
