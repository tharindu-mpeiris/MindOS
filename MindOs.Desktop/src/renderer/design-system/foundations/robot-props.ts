/**
 * The things the robot uses while it acts something out, drawn with the robot's own colours
 * (the classes are `mos-robot`'s).
 */
import { svg, type SVGTemplateResult } from 'lit';
import type { Prop } from './robot-acts';

/** Held in the right hand; drawn upright around its own middle. */
const HELD: Partial<Record<Prop, SVGTemplateResult>> = {
  apple: svg`
    <path class="tongue ink" stroke-width="1.5" d="M0 -6Q-8 -8 -8 0Q-7 7 -2 7Q0 6 2 7Q7 7 8 0Q8 -8 0 -6Z"></path>
    <path class="ink" stroke-width="1.6" d="M0 -6Q0 -9 2 -11"></path>`,
  cup: svg`
    <path class="ink" stroke-width="1.8" d="M6 -4Q12 -4 11 1Q10 5 5 4"></path>
    <path class="white ink" stroke-width="1.5" d="M-7 -8H7L5.5 7H-5.5Z"></path>
    <path class="sole" stroke-width="2.4" d="M-5.6 -1H5.6"></path>`,
};

/** In front of the body, behind the hands. */
const IN_FRONT: Partial<Record<Prop, SVGTemplateResult>> = {
  book: svg`
    <path class="tongue ink" stroke-width="1.6" d="M70 94L48 89V109L70 114L92 109V89Z"></path>
    <path class="trim" stroke-width="2" d="M51 87.5L70 92L89 87.5"></path>
    <path class="ink" stroke-width="1.4" d="M70 94V114"></path>`,
  laptop: svg`
    <path class="metal ink" stroke-width="1.6" d="M53 92H87L89 112H51Z"></path>
    <circle class="tone" cx="70" cy="102" r="2.8"></circle>`,
  guitar: svg`<g transform="rotate(24 70 100)">
    <path class="ink" stroke-width="7" d="M62 100H22"></path>
    <path class="wood-dark" stroke-width="4" d="M62 100H22"></path>
    <path
      class="wood ink"
      stroke-width="1.8"
      d="M58 90Q68 85 74 91Q80 84 92 87Q101 100 92 113Q80 116 74 109Q68 115 58 110Q52 100 58 90Z"
    ></path>
    <circle class="ink-fill" cx="71" cy="100" r="4.5"></circle>
    <path class="trim" stroke-width="0.9" d="M28 99H86M28 101.5H86"></path>
  </g>`,
};

const note = svg`
  <path class="ink" stroke-width="1.8" d="M3 2V-9L10 -11V0"></path>
  <ellipse class="tone ink" stroke-width="1" cx="0.4" cy="2" rx="3.2" ry="2.5"></ellipse>
  <ellipse class="tone ink" stroke-width="1" cx="7.4" cy="0" rx="3.2" ry="2.5"></ellipse>`;
const snore = svg`
  <path class="trim" stroke-width="5" d="M-4 -5H4L-4 5H4"></path>
  <path class="ink" stroke-width="2.2" d="M-4 -5H4L-4 5H4"></path>`;
const tear = svg`<path class="tear ink" stroke-width="1" d="M0 -4Q4 1 0 3Q-4 1 0 -4Z"></path>`;

/** A row of ripples, wider than the surface by the distance it slides. */
const WAVES = `M-4 106q5 -6 10 0${'t10 0'.repeat(16)}`;

/** Where a drifting shape starts, how far it goes, and how much earlier than the others it set off. */
type Path = readonly [x: number, y: number, dx: number, dy: number, ahead: number];

/** Copies of a shape that drift along their paths, fading in and out. */
function drift(shape: SVGTemplateResult, seconds: number, period: number, paths: readonly Path[]): SVGTemplateResult[] {
  return paths.map(([x, y, dx, dy, ahead]) => {
    const share = ((seconds + ahead) % period) / period;
    return svg`<g
      opacity=${Math.sin(share * Math.PI)}
      transform="translate(${x + dx * share} ${y + dy * share})"
    >${shape}</g>`;
  });
}

/**
 * What the robot holds in its right hand.
 *
 * @param props - The act's props.
 * @param upright - The rotation that cancels the arm's.
 * @returns The drawing, with the hand at the origin.
 */
export function held(props: readonly Prop[], upright: number): SVGTemplateResult[] {
  return props.flatMap((prop) => {
    const thing = HELD[prop];
    return thing ? [svg`<g transform="translate(0 11) rotate(${upright}) scale(1.3)">${thing}</g>`] : [];
  });
}

/**
 * What stands between the body and the hands.
 *
 * @param props - The act's props.
 * @returns The drawing, in the body's own coordinates.
 */
export function inFront(props: readonly Prop[]): SVGTemplateResult[] {
  return props.flatMap((prop) => IN_FRONT[prop] ?? []);
}

/**
 * What floats around the robot.
 *
 * @param props - The act's props.
 * @param seconds - Since the act began.
 * @returns The drawing, in the surface's coordinates.
 */
export function around(props: readonly Prop[], seconds: number): SVGTemplateResult[] {
  return props.flatMap((prop) => {
    switch (prop) {
      case 'notes':
        return drift(note, seconds, 2.2, [
          [14, 44, -4, -32, 0],
          [118, 40, 5, -28, 1.1],
        ]);
      case 'zzz':
        return drift(snore, seconds, 3.9, [
          [40, 78, 16, -58, 0],
          [40, 78, 16, -58, 1.3],
          [40, 78, 16, -58, 2.6],
        ]);
      case 'tears':
        return drift(tear, seconds, 1.35, [
          [54, 58, -5, 32, 0],
          [86, 58, 5, 32, 0.45],
          [54, 58, -5, 32, 0.9],
        ]);
      case 'water':
        return [
          svg`<g transform="translate(${-20 + ((seconds * 14) % 20)} 0)">
            <path class="deep" d="${WAVES}V160H-4Z"></path>
            <path class="sea" stroke-width="3.5" d=${WAVES}></path>
          </g>`,
        ];
      default:
        return [];
    }
  });
}
