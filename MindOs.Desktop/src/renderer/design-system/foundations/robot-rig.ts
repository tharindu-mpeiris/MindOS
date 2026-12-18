/**
 * The robot's skeleton: how its joints are set for each state, gesture and step.
 *
 * Pure maths, no DOM, so it's unit-tested. Units are the drawing's own (a 140 × 160 box), angles
 * are degrees, clockwise. A limb at 0° hangs straight down.
 */

/** Every visual state the robot can show. */
export type RobotLook =
  | 'offline'
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'speaking'
  | 'error';

/** An upper-joint and a lower-joint angle (shoulder and elbow, or hip and knee). */
export interface Joints {
  readonly upper: number;
  readonly lower: number;
}

/** How the mouth is shaped right now. Both run from 0 to 1. */
export interface Mouth {
  /** How far the jaw is open. */
  readonly open: number;
  /** Lip width: 0 is a rounded "oo", 1 a stretched "ee". */
  readonly wide: number;
}

/** Everything that can move while the robot stands facing the user. */
export interface Pose {
  readonly leftShoulder: number;
  readonly leftElbow: number;
  readonly rightShoulder: number;
  readonly rightElbow: number;
  /** 0 is a relaxed fist, 1 an open hand. */
  readonly leftHand: number;
  readonly rightHand: number;
  /** Body weight to one side, over planted feet. */
  readonly sway: number;
  /** How far the body sinks, which bends the knees. */
  readonly dip: number;
  /** Heel lift of each foot. */
  readonly leftHeel: number;
  readonly rightHeel: number;
  /** Head roll, and how far the face turns sideways. */
  readonly tilt: number;
  readonly turn: number;
  readonly eyeX: number;
  readonly eyeY: number;
  readonly leftBrow: number;
  readonly rightBrow: number;
  /** Positive slants the inner ends up (worried). */
  readonly worry: number;
  /** -1 is a frown, 1 a smile. */
  readonly smile: number;
  /** How far the mouth opens without the voice (a yawn, a laugh). */
  readonly jaw: number;
  /** 0 is eyes open, 1 closed. */
  readonly lids: number;
  /** How far the head bows. */
  readonly nod: number;
  /** A leg's own joints, used as far as it's loose: 0 stands on the ground, 1 moves freely. */
  readonly leftLoose: number;
  readonly leftHip: number;
  readonly leftKnee: number;
  readonly rightLoose: number;
  readonly rightHip: number;
  readonly rightKnee: number;
  /** The whole body: off the ground, sideways, head over heels (degrees), and its scale. */
  readonly lift: number;
  readonly shift: number;
  readonly turnover: number;
  readonly size: number;
  /** Turning on the spot: 1 faces the user, 0 is edge-on, -1 has gone half way round. */
  readonly face: number;
}

export const THIGH = 15;
export const SHIN = 14;
const HIP_Y = 110;
const ANKLE_Y = HIP_Y + THIGH + SHIN - 0.05;

/** Standing at ease. */
export const REST: Pose = {
  leftShoulder: 14,
  leftElbow: -8,
  rightShoulder: -14,
  rightElbow: 8,
  leftHand: 0,
  rightHand: 0,
  sway: 0,
  dip: 0,
  leftHeel: 0,
  rightHeel: 0,
  tilt: 0,
  turn: 0,
  eyeX: 0,
  eyeY: 0,
  leftBrow: 0,
  rightBrow: 0,
  worry: 0,
  smile: 1,
  jaw: 0,
  lids: 0,
  nod: 0,
  leftLoose: 0,
  leftHip: 0,
  leftKnee: 0,
  rightLoose: 0,
  rightHip: 0,
  rightKnee: 0,
  lift: 0,
  shift: 0,
  turnover: 0,
  size: 1,
  face: 1,
};

const PROBLEM: Partial<Pose> = {
  leftShoulder: 24,
  leftElbow: 12,
  rightShoulder: -24,
  rightElbow: -12,
  leftHand: 1,
  rightHand: 1,
  tilt: 3,
  eyeY: 1,
  worry: 1,
  smile: -0.8,
};

const LOOKS: Record<RobotLook, Partial<Pose>> = {
  idle: {},
  connecting: { leftBrow: 1, rightBrow: 1, smile: 0.7 },
  listening: { leftShoulder: 118, leftElbow: 48, leftHand: 1, tilt: -6, leftBrow: 2, rightBrow: 2, smile: 0.6 },
  hearing: { leftShoulder: 118, leftElbow: 48, leftHand: 1, tilt: -6, leftBrow: 3, rightBrow: 3, smile: 0.7 },
  thinking: { rightShoulder: 10, rightElbow: 151, tilt: 4, eyeX: 2, eyeY: -3, leftBrow: 2, rightBrow: -1, smile: -0.1 },
  speaking: {},
  error: PROBLEM,
  offline: PROBLEM,
};

/** Hand gestures people make while they talk; {@link WAVE} opens a conversation. */
const GESTURES: readonly Partial<Pose>[] = [
  // Both palms out: "here's the thing".
  { leftShoulder: 38, leftElbow: 72, rightShoulder: -38, rightElbow: -72, leftHand: 1, rightHand: 1, sway: 1 },
  // One hand explaining, weight on the other leg.
  { rightShoulder: -48, rightElbow: -62, rightHand: 1, sway: -2.4, rightHeel: 16, tilt: -3, turn: 0.25 },
  { leftShoulder: 48, leftElbow: 62, leftHand: 1, sway: 2.4, leftHeel: -16, tilt: 3, turn: -0.25 },
  // Hand to chest.
  { rightShoulder: -22, rightElbow: 104, rightHand: 1, sway: 1.6, tilt: 2, leftHeel: -10 },
  // Hands together in front, then a relaxed beat with the arms down.
  { leftShoulder: 20, leftElbow: -82, rightShoulder: -20, rightElbow: 82, sway: -1.2, dip: 0.2 },
  { sway: 2, leftHeel: -12, tilt: 1 },
];
const WAVE: Partial<Pose> = { rightShoulder: -112, rightElbow: -34, rightHand: 1, tilt: -5, sway: -1.6 };

/** How many talking gestures there are to pick from. */
export const GESTURE_COUNT = GESTURES.length;

/** The gesture index that stands for a wave hello. */
export const WAVE_GESTURE = -1;

/**
 * The pose to head for in a state.
 *
 * @param look - The robot's state.
 * @param seconds - Running time, for the slow movements no living body is without.
 * @returns The pose.
 */
export function lookPose(look: RobotLook, seconds = 0): Pose {
  const pose = { ...REST, ...LOOKS[look] };
  if (look === 'idle' || look === 'offline' || look === 'error') return pose;
  const sway = Math.sin(seconds * 0.9) * 1.1;
  // Small nods while the user speaks: "I'm following".
  const nod = look === 'hearing' ? Math.max(0, Math.sin(seconds * 3.2)) * 3 : 0;
  const glance = look === 'connecting' ? Math.sin(seconds * 2) * 2 : 0;
  return { ...pose, sway: pose.sway + sway, tilt: pose.tilt + nod, eyeX: pose.eyeX + glance };
}

/**
 * The pose while talking: a gesture, moved by the rhythm of the voice.
 *
 * @param gesture - Which gesture, or {@link WAVE_GESTURE}.
 * @param seconds - Running time.
 * @param energy - How loud the voice is right now, 0 to 1.
 * @returns The pose.
 */
export function talkingPose(gesture: number, seconds: number, energy: number): Pose {
  const waving = gesture === WAVE_GESTURE;
  const pose = { ...REST, ...(waving ? WAVE : GESTURES[gesture % GESTURE_COUNT]) };
  // Hands beat with the voice; a pause in the speech is a pause in the hands.
  const beat = Math.sin(seconds * 7) * energy;
  const raised = (angle: number, rest: number): number => (Math.abs(angle - rest) > 1 ? beat * 9 : beat * 2);
  return {
    ...pose,
    leftElbow: pose.leftElbow + raised(pose.leftElbow, REST.leftElbow),
    rightElbow: pose.rightElbow + (waving ? Math.sin(seconds * 9) * 20 : -raised(pose.rightElbow, REST.rightElbow)),
    sway: pose.sway + Math.sin(seconds * 1.3) * 0.8,
    dip: pose.dip + energy * 0.2,
    tilt: pose.tilt + Math.sin(seconds * 2.3) * 1.6 + beat,
    leftBrow: energy * 2.5,
    rightBrow: energy * 2.5,
  };
}

/**
 * Move a pose towards another, the way muscles do: quickly at first, then settling.
 *
 * @param from - The current pose.
 * @param to - The pose to reach.
 * @param elapsed - Seconds since the last step.
 * @param rate - How quickly; lively movements need more than talking does.
 * @returns The pose in between, and whether it has arrived.
 */
export function approach(from: Pose, to: Pose, elapsed: number, rate = 8): { pose: Pose; settled: boolean } {
  const share = 1 - Math.exp(-elapsed * rate);
  let settled = true;
  const next: Record<string, number> = {};
  for (const key of Object.keys(to) as (keyof Pose)[]) {
    const gap = to[key] - from[key];
    if (Math.abs(gap) > 0.05) settled = false;
    next[key] = from[key] + gap * share;
  }
  return settled ? { pose: to, settled } : { pose: next as unknown as Pose, settled };
}

/**
 * The hip and knee angles that keep a foot planted while the body moves above it.
 *
 * @param hipX - Where the hip is.
 * @param footX - Where the foot stands.
 * @param dip - How far the body has sunk.
 * @param outward - Which way the knee bends: -1 to the left, 1 to the right.
 * @returns The leg's joints.
 */
export function plantedLeg(hipX: number, footX: number, dip: number, outward: -1 | 1): Joints {
  const dx = footX - hipX;
  const dy = ANKLE_Y - (HIP_Y + dip);
  const reach = Math.min(Math.hypot(dx, dy), THIGH + SHIN);
  const straight = degrees(Math.atan2(-dx, dy));
  const hip = degrees(Math.acos(clampUnit((THIGH ** 2 + reach ** 2 - SHIN ** 2) / (2 * THIGH * reach))));
  const knee = 180 - degrees(Math.acos(clampUnit((THIGH ** 2 + SHIN ** 2 - reach ** 2) / (2 * THIGH * SHIN))));
  // A thigh turned clockwise points left on screen, so a left-bending knee opens positively.
  return { upper: straight - outward * hip, lower: outward * knee };
}

/**
 * A leg between standing on the ground and moving freely.
 *
 * @param planted - Its joints when the foot stays on the ground.
 * @param free - Its joints when it doesn't.
 * @param loose - How free it is, 0 to 1.
 * @returns The leg's joints.
 */
export function looseLeg(planted: Joints, free: Joints, loose: number): Joints {
  return {
    upper: planted.upper + (free.upper - planted.upper) * loose,
    lower: planted.lower + (free.lower - planted.lower) * loose,
  };
}

/** How wide the body still looks from the side. */
const EDGE_ON = 0.45;
const GROUND_Y = 151;
/** The body's middle, which it turns over around. */
const MIDDLE_Y = 75;
/** From the middle to the side of the body, which it rests on when it lies down. */
const HALF_WIDTH = 36;

/**
 * Places the whole body: standing, in the air, turned round or lying down. However far it has
 * turned over, it rests on the ground rather than floating or sinking.
 *
 * @param pose - The pose.
 * @returns An SVG transform.
 */
export function bodyTransform({ lift, shift, turnover, size, face }: Pose): string {
  const standing = GROUND_Y - MIDDLE_Y;
  const angle = radians(turnover);
  const drop = standing - Math.abs(Math.cos(angle)) * standing - Math.abs(Math.sin(angle)) * HALF_WIDTH;
  // Edge-on it would vanish; a body has depth.
  const width = Math.max(Math.abs(face), EDGE_ON) * (face < 0 ? -1 : 1);
  return (
    `translate(${70 + shift} ${GROUND_Y - lift + drop * size}) scale(${size * width} ${size}) ` +
    `translate(-70 ${-GROUND_Y}) rotate(${turnover} 70 ${MIDDLE_Y})`
  );
}

/** One moment of walking, seen from the side and facing right. */
export interface Step {
  readonly nearLeg: Joints;
  readonly farLeg: Joints;
  readonly nearArm: Joints;
  readonly farArm: Joints;
  /** Moves the body so the supporting foot stays on the ground. */
  readonly rise: number;
}

/** Ground covered by one full cycle (two steps). */
export const CYCLE_LENGTH = 54;
/** Faster than this and the legs blur, so quicker walks take it as their limit. */
const MAX_CYCLES_PER_SECOND = 3.4;

/**
 * How fast the legs turn over at a walking speed.
 *
 * @param speed - Pixels per second across the screen.
 * @returns Radians of the walk cycle per second.
 */
export function cadence(speed: number): number {
  return Math.min(speed / CYCLE_LENGTH, MAX_CYCLES_PER_SECOND) * 2 * Math.PI;
}

/**
 * The walk cycle.
 *
 * @param phase - Where in the cycle, in radians.
 * @returns The joints at that moment.
 */
export function walkStep(phase: number): Step {
  const near = walkingLeg(phase);
  const far = walkingLeg(phase + Math.PI);
  const swing = 30 * Math.sin(phase);
  return {
    nearLeg: near,
    farLeg: far,
    // Arms swing against the legs.
    nearArm: { upper: swing, lower: -28 },
    farArm: { upper: -swing, lower: -28 },
    rise: THIGH + SHIN - Math.max(legHeight(near), legHeight(far)),
  };
}

function walkingLeg(phase: number): Joints {
  // The knee bends only while the leg swings forward.
  return { upper: -27 * Math.sin(phase), lower: 6 + 46 * Math.max(0, Math.cos(phase)) };
}

function legHeight(leg: Joints): number {
  return THIGH * Math.cos(radians(leg.upper)) + SHIN * Math.cos(radians(leg.upper + leg.lower));
}

function radians(angle: number): number {
  return (angle * Math.PI) / 180;
}

function degrees(angle: number): number {
  return (angle * 180) / Math.PI;
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(-1, value));
}
