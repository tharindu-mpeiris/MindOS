/**
 * `<mos-robot>`: the approved human-like MindOS robot. One look per voice state, a mouth that
 * follows the voice, hands and legs that move while it talks, and a walk.
 *
 * Drawn as SVG rather than shipped as an image, so it re-tints per state and stays crisp at any
 * display scale. Frames are drawn only while something moves: an idle robot costs a blink.
 */
import { css, html, type PropertyValues, svg, type SVGTemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';
import {
  approach,
  cadence,
  GESTURE_COUNT,
  type Joints,
  lookPose,
  type Mouth,
  plantedLeg,
  type Pose,
  type RobotLook,
  SHIN,
  talkingPose,
  THIGH,
  WAVE_GESTURE,
  walkStep,
} from '../foundations/robot-rig';

export type { RobotLook } from '../foundations/robot-rig';

/** Which way the robot is walking, and how fast. */
export interface RobotGait {
  readonly facing: 'left' | 'right';
  /** Pixels per second across the screen. */
  readonly speed: number;
}

const UPPER_ARM = 13;
const FOREARM = 12;
/** Standing still, half the display's frames are plenty and cost half as much. */
const STANDING_FRAME_MS = 30;
/** A long gap (the robot was hidden) must not become one huge step. */
const MAX_STEP_SECONDS = 0.1;
/** Below this the lips are closed. */
const LIPS_PART = 0.08;
const CLOSED: Mouth = { open: 0, wide: 0.5 };
/** Reduced motion: an open mouth still shows that it's talking, without moving. */
const STILL_TALKING: Mouth = { open: 0.5, wide: 0.6 };
/** Looks whose pose doesn't change, so nothing needs drawing once it's reached. */
const STILL_LOOKS: ReadonlySet<RobotLook> = new Set(['idle', 'offline', 'error']);

/**
 * The robot. Decorative to assistive technology: the page gives the interactive wrapper its
 * accessible name and announces state changes.
 *
 * @property look - Which state to show.
 * @property gait - Set while it walks; `null` when it stands.
 * @property mouthSource - Called for every frame: the shape of the mouth for the voice playing now.
 */
@customElement('mos-robot')
export class MosRobot extends MosElement {
  @property({ reflect: true }) look: RobotLook = 'idle';
  @property({ attribute: false }) gait: RobotGait | null = null;
  @property({ attribute: false }) mouthSource: (() => Mouth) | null = null;

  @state() private pose: Pose = lookPose('idle');
  @state() private mouth: Mouth = CLOSED;
  @state() private phase = 0;

  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private frame: number | undefined;
  private lastFrame = 0;
  private seconds = 0;
  private energy = 0;
  private gesture = 0;
  private gestureEnds = 0;
  private greeted = false;

  static override styles = [
    baseStyles,
    css`
      :host {
        --tone: var(--mos-color-accent);
        display: block;
        width: 140px;
        height: 160px;
      }
      :host([look='thinking']) {
        --tone: var(--mos-color-think);
      }
      :host([look='speaking']) {
        --tone: var(--mos-color-speak);
      }
      :host([look='error']),
      :host([look='offline']) {
        --tone: var(--mos-color-danger);
      }
      svg {
        display: block;
        overflow: visible;
        fill: none;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      /* Only what's drawn takes the pointer; clicks between the limbs reach the app behind. */
      .body {
        pointer-events: visiblePainted;
      }
      .shadow {
        fill: var(--mos-robot-ink);
        opacity: 0.2;
      }
      .ink {
        stroke: var(--mos-robot-ink);
      }
      .ink-fill {
        fill: var(--mos-robot-ink);
      }
      .skin {
        fill: var(--mos-robot-skin);
      }
      .chin {
        stroke: var(--mos-robot-skin-shade);
      }
      .blush {
        fill: var(--mos-robot-blush);
        opacity: 0.65;
      }
      .hair {
        fill: var(--mos-robot-hair);
      }
      .shine {
        stroke: var(--mos-robot-hair-shine);
      }
      .jacket {
        fill: var(--mos-robot-jacket);
      }
      .white {
        fill: var(--mos-chrome-1);
      }
      .trim {
        stroke: var(--mos-chrome-1);
      }
      .metal {
        fill: var(--mos-chrome-2);
      }
      .tone {
        fill: var(--tone);
        transition: fill var(--mos-motion-base) var(--mos-ease-out);
      }
      .sole {
        stroke: var(--tone);
      }
      .iris {
        fill: var(--tone);
      }
      /* A problem tints the lights, not the eyes: red eyes look angry rather than sorry. */
      :host([look='error']) .iris,
      :host([look='offline']) .iris {
        fill: var(--mos-color-accent);
      }
      .sleeve {
        stroke: var(--mos-robot-sleeve);
      }
      .sleeve.far {
        stroke: var(--mos-robot-sleeve-far);
      }
      .trousers {
        stroke: var(--mos-robot-trousers);
      }
      .trousers.far {
        stroke: var(--mos-robot-trousers-far);
      }
      .mouth {
        fill: var(--mos-robot-mouth);
      }
      .tongue {
        fill: var(--mos-robot-tongue);
      }
      .eye {
        transform-box: fill-box;
        transform-origin: center;
        animation: blink 5s ease-in-out infinite;
      }
      :host([look='connecting']) .tone {
        animation: glow 1s ease-in-out infinite alternate;
      }
      :host([look='hearing']) .ear .tone {
        transform-box: fill-box;
        transform-origin: center;
        animation: pulse 1.2s ease-in-out infinite;
      }
      @keyframes blink {
        0%,
        94%,
        100% {
          transform: scaleY(1);
        }
        97% {
          transform: scaleY(0.08);
        }
      }
      @keyframes glow {
        to {
          opacity: 0.35;
        }
      }
      @keyframes pulse {
        50% {
          transform: scale(1.5);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        * {
          animation: none !important;
        }
      }
    `,
  ];

  override connectedCallback(): void {
    super.connectedCallback();
    this.wake();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('look')) {
      if (this.look === 'connecting') this.greeted = false;
      this.gestureEnds = 0;
    }
    if (changed.has('look') || changed.has('gait')) this.wake();
  }

  // ── Motion ───────────────────────────────────────────────────────────────

  private wake(): void {
    if (this.reducedMotion.matches) {
      this.pose = this.look === 'speaking' ? talkingPose(0, 0, 0) : lookPose(this.look);
      this.mouth = this.look === 'speaking' ? STILL_TALKING : CLOSED;
      return;
    }
    if (this.frame !== undefined || !this.isConnected) return;
    this.lastFrame = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    if (!this.gait && now - this.lastFrame < STANDING_FRAME_MS) return;
    const elapsed = Math.min(Math.max(now - this.lastFrame, 0) / 1000, MAX_STEP_SECONDS);
    this.lastFrame = now;
    this.seconds += elapsed;

    const still = STILL_LOOKS.has(this.look);
    this.mouth = still ? CLOSED : (this.mouthSource?.() ?? CLOSED);
    // The body follows the voice more slowly than the lips do.
    this.energy += (this.mouth.open - this.energy) * Math.min(1, elapsed * 5);
    const { pose, settled } = approach(this.pose, this.target(), elapsed);
    this.pose = pose;
    if (this.gait) this.phase += cadence(this.gait.speed) * elapsed;

    if (still && settled && !this.gait) {
      cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
  };

  private target(): Pose {
    if (this.look !== 'speaking') return lookPose(this.look, this.seconds);
    if (this.seconds >= this.gestureEnds) {
      // The first words of a conversation come with a wave; after that, never the same twice.
      const skip = 1 + Math.floor(Math.random() * (GESTURE_COUNT - 1));
      this.gesture = this.greeted ? (Math.max(this.gesture, 0) + skip) % GESTURE_COUNT : WAVE_GESTURE;
      this.greeted = true;
      this.gestureEnds = this.seconds + 1.3 + Math.random() * 1.4;
    }
    return talkingPose(this.gesture, this.seconds, this.energy);
  }

  // ── Drawing ──────────────────────────────────────────────────────────────

  override render() {
    return html`<svg viewBox="0 0 140 160" width="140" height="160" aria-hidden="true">
      <ellipse class="shadow" cx="70" cy="151" rx="27" ry="4"></ellipse>
      <g class="body">${this.gait ? this.walking(this.gait) : this.standing()}</g>
    </svg>`;
  }

  private standing(): SVGTemplateResult {
    const { pose } = this;
    const left = plantedLeg(62 + pose.sway, 62, pose.dip, -1);
    const right = plantedLeg(78 + pose.sway, 78, pose.dip, 1);
    return svg`
      <g transform="translate(${pose.sway} ${pose.dip})">
        ${leg(62, left, frontShoe(pose.leftHeel - left.upper - left.lower))}
        ${leg(78, right, frontShoe(pose.rightHeel - right.upper - right.lower))}
        ${frontTorso}
        ${this.head(pose.turn, pose.tilt, false)}
        ${arm(54, 82, { upper: pose.leftShoulder, lower: pose.leftElbow }, pose.leftHand > 0.5)}
        ${arm(86, 82, { upper: pose.rightShoulder, lower: pose.rightElbow }, pose.rightHand > 0.5)}
      </g>`;
  }

  private walking(gait: RobotGait): SVGTemplateResult {
    const step = walkStep(this.phase);
    const roll = (joints: Joints): number => -(joints.upper + joints.lower) * 0.75;
    return svg`
      <g transform=${gait.facing === 'left' ? 'translate(140 0) scale(-1 1)' : ''}>
        <g transform="translate(0 ${step.rise})">
          ${arm(73, 83, step.farArm, false, true)}
          ${leg(73, step.farLeg, sideShoe(roll(step.farLeg), true), true)}
          ${leg(67, step.nearLeg, sideShoe(roll(step.nearLeg), false))}
          ${sideTorso}
          ${this.head(1, 2, true)}
          ${arm(65, 84, step.nearArm, false)}
        </g>
      </g>`;
  }

  private head(turn: number, tilt: number, side: boolean): SVGTemplateResult {
    const { pose } = this;
    const shift = turn * 7;
    return svg`<g transform="rotate(${tilt} 70 70)">
      ${side ? null : svg`${ear(40)}${ear(100)}`}
      <path class="skin ink" stroke-width="2" d="M40 40Q40 15 70 15Q100 15 100 40V48Q99 71 70 71Q41 71 40 48Z"></path>
      <path class="chin" stroke-width="1.4" d="M47 62Q55 70 70 70Q85 70 93 62"></path>
      <ellipse class="blush" cx=${50 + shift} cy="56" rx="4" ry="2.5"></ellipse>
      <ellipse class="blush" cx=${90 + shift * 0.6} cy="56" rx="4" ry="2.5"></ellipse>
      ${eye(58 + shift, pose.eyeX + turn * 1.4, pose.eyeY)}
      ${eye(82 + shift, pose.eyeX + turn * 1.4, pose.eyeY)}
      <g transform="translate(${shift} 0)">
        ${brow(58, pose.leftBrow, -pose.worry)}
        ${brow(82, pose.rightBrow, pose.worry)}
        ${mouth(this.mouth, pose.smile)}
      </g>
      <path
        class="hair ink"
        stroke-width="2"
        d="M38 43Q33 20 50 12Q58 2 74 6Q80 1 88 4Q86 8 87 10Q106 18 102 43Q98 37 97 30Q88 31 81 24Q79 29 74 30Q68 29 66 24Q58 32 45 31Q43 38 38 43Z"
      ></path>
      <path class="shine" stroke-width="3" d="M52 17Q61 9 73 12"></path>
      ${side ? ear(42) : null}
    </g>`;
  }
}

// ── Parts ────────────────────────────────────────────────────────────────────

const frontTorso = svg`
  <path class="metal ink" stroke-width="1.6" d="M66 68H74V78H66Z"></path>
  <path class="jacket ink" stroke-width="2" d="M52 82Q54 75 63 75H77Q86 75 88 82L86 110Q70 115 54 110Z"></path>
  <path class="white ink" stroke-width="1.5" d="M62 75L70 85L78 75Z"></path>
  <path class="ink" stroke-width="1.3" d="M70 85V111"></path>
  <path class="trim" stroke-width="2.4" d="M55 106.5Q70 111 85 106.5"></path>
  <circle class="ink-fill" cx="79" cy="94" r="4.6"></circle>
  <circle class="tone" cx="79" cy="94" r="2.9"></circle>`;

const sideTorso = svg`
  <path class="metal ink" stroke-width="1.6" d="M66 68H74V78H66Z"></path>
  <path class="jacket ink" stroke-width="2" d="M56 82Q57 75 63 75H77Q83 75 84 82L83 110Q70 115 57 110Z"></path>
  <path class="white ink" stroke-width="1.5" d="M62 75L74 85L78 75Z"></path>
  <path class="ink" stroke-width="1.3" d="M74 85V111"></path>
  <path class="trim" stroke-width="2.4" d="M58 106.5Q70 111 82 106.5"></path>
  <circle class="ink-fill" cx="79" cy="94" r="4.6"></circle>
  <circle class="tone" cx="79" cy="94" r="2.9"></circle>`;

const fist = svg`
  <circle class="white ink" stroke-width="1.5" cy="4" r="5.2"></circle>
  <path class="ink" stroke-width="1.5" d="M1.5 3.5Q3 5.5 1 7"></path>`;

const FINGERS = 'M-3 4V11M0 4V12.5M3 4V11M-4 2L-7.5 5';
const openHand = svg`
  <path class="ink" stroke-width="5.4" d=${FINGERS}></path>
  <circle class="white ink" stroke-width="1.5" cy="4" r="5.2"></circle>
  <path class="trim" stroke-width="2.8" d=${FINGERS}></path>`;

/** A two-part limb: outlined, jointed, with a hand or shoe at the end. */
function limb(
  x: number,
  y: number,
  joints: Joints,
  lengths: readonly [number, number],
  width: number,
  colour: string,
  end: SVGTemplateResult,
): SVGTemplateResult {
  const [upper, lower] = lengths;
  return svg`<g transform="translate(${x} ${y}) rotate(${joints.upper})">
    <path class="ink" stroke-width=${width + 3} d="M0 0V${upper}"></path>
    <g transform="translate(0 ${upper}) rotate(${joints.lower})">
      <path class="ink" stroke-width=${width + 3} d="M0 0V${lower}"></path>
      <g transform="translate(0 ${lower})">${end}</g>
      <path class=${colour} stroke-width=${width} d="M0 0V${lower}"></path>
    </g>
    <path class=${colour} stroke-width=${width} d="M0 0V${upper}"></path>
  </g>`;
}

function arm(x: number, y: number, joints: Joints, open: boolean, far = false): SVGTemplateResult {
  return limb(x, y, joints, [UPPER_ARM, FOREARM], 8, far ? 'sleeve far' : 'sleeve', open ? openHand : fist);
}

function leg(x: number, joints: Joints, shoe: SVGTemplateResult, far = false): SVGTemplateResult {
  return limb(x, 110, joints, [THIGH, SHIN], 9, far ? 'trousers far' : 'trousers', shoe);
}

function frontShoe(angle: number): SVGTemplateResult {
  return svg`<g transform="rotate(${angle})">
    <path class="white ink" stroke-width="1.5" d="M-6 0Q0 -4 6 0Q9 5 8 10H-8Q-9 5 -6 0Z"></path>
    <path class="sole" stroke-width="2.6" d="M-7 9.5H7"></path>
  </g>`;
}

function sideShoe(angle: number, far: boolean): SVGTemplateResult {
  return svg`<g transform="rotate(${angle})">
    <path class="${far ? 'metal' : 'white'} ink" stroke-width="1.5" d="M-6 -2H4Q6 3 12 4Q15 6 14 10H-6Z"></path>
    <path class="sole" stroke-width="2.6" d="M-5 9.5H13"></path>
  </g>`;
}

function ear(x: number): SVGTemplateResult {
  return svg`<g class="ear">
    <circle class="metal ink" stroke-width="1.8" cx=${x} cy="47" r="7.5"></circle>
    <circle class="tone" cx=${x} cy="47" r="3.6"></circle>
  </g>`;
}

function eye(x: number, lookX: number, lookY: number): SVGTemplateResult {
  return svg`<g transform="translate(${x} 45)"><g class="eye">
    <ellipse class="white ink" stroke-width="1.4" rx="6" ry="7.4"></ellipse>
    <ellipse class="iris" cx=${lookX} cy=${lookY + 0.6} rx="4.1" ry="5.2"></ellipse>
    <ellipse class="ink-fill" cx=${lookX} cy=${lookY + 0.9} rx="2.2" ry="3"></ellipse>
    <circle class="white" cx=${lookX + 1.6} cy=${lookY - 1.6} r="1.5"></circle>
  </g></g>`;
}

function brow(x: number, raise: number, slant: number): SVGTemplateResult {
  const y = 33.5 - raise;
  return svg`<path
    class="ink"
    stroke-width="2.4"
    d="M${x - 5} ${y - slant * 2}Q${x} ${y - 3 + Math.abs(slant) * 3} ${x + 5} ${y + slant * 2}"
  ></path>`;
}

/** Lips: a curve when closed; open, a shape with teeth and tongue that follows the voice. */
function mouth(shape: Mouth, smile: number): SVGTemplateResult {
  if (shape.open < LIPS_PART) {
    return svg`<path class="ink" stroke-width="2" d="M64.5 ${60 - smile * 1.5}Q70 ${60 + smile * 4} 75.5 ${60 - smile * 1.5}"></path>`;
  }
  const half = 3 + shape.wide * 4.2;
  const drop = 2 + shape.open * 8;
  const top = 58.5 - shape.open;
  return svg`
    <path
      class="mouth ink"
      stroke-width="1.8"
      d="M${70 - half} ${top}Q70 ${top - 1.6} ${70 + half} ${top}Q${70 + half * 0.8} ${top + drop} 70 ${top + drop}Q${70 - half * 0.8} ${top + drop} ${70 - half} ${top}Z"
    ></path>
    ${shape.open > 0.25 ? svg`<path class="trim" stroke-width="1.6" d="M${70 - half * 0.6} ${top + 1.2}H${70 + half * 0.6}"></path>` : null}
    ${shape.open > 0.4 ? svg`<ellipse class="tongue" cx="70" cy=${top + drop - 1.9} rx=${half * 0.5} ry="1.4"></ellipse>` : null}`;
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-robot': MosRobot;
  }
}
