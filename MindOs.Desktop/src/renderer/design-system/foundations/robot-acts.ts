/**
 * What the robot's body does in each activity (dance, jump, sleep...).
 *
 * Like the rig it builds on, pure maths and no DOM: an act is a pose for every moment, plus what
 * it holds. The component plays it and returns to the conversation's own pose by itself.
 */
import type { Activity } from '../../../shared/desktop-protocol';
import { type Pose, REST } from './robot-rig';

/** Things an act shows: held in the right hand, in front of the body, or in the air around it. */
export type Prop = 'apple' | 'cup' | 'book' | 'laptop' | 'guitar' | 'notes' | 'zzz' | 'tears' | 'water';

/** One activity, ready to play. */
export interface Act {
  /** How long it lasts. */
  readonly seconds: number;
  /** The body at a moment; joints it doesn't mention are at rest. */
  readonly pose: (seconds: number) => Partial<Pose>;
  readonly props?: readonly Prop[];
  /** Seen from the side, running on the spot at this many pixels per second. */
  readonly running?: number;
  /** Ends when the voice does, rather than at a fixed time. */
  readonly sung?: boolean;
  /** The user's voice ends it, the way it wakes a person up. */
  readonly restful?: boolean;
}

/** Back and forth between -1 and 1, `rate` times a second. */
const swing = (seconds: number, rate: number): number => Math.sin(seconds * rate * 2 * Math.PI);
/** The same between 0 and 1, starting at 0. */
const beat = (seconds: number, rate: number): number => (1 - Math.cos(seconds * rate * 2 * Math.PI)) / 2;
/** From 0 to 1 between two moments, eased at both ends. */
const ease = (seconds: number, from: number, to: number): number => {
  const share = Math.min(1, Math.max(0, (seconds - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

const HANDS_TOGETHER = { leftShoulder: 20, leftElbow: -82, rightShoulder: -20, rightElbow: 82 };
const OPEN_HANDS = { leftHand: 1, rightHand: 1 };
/** Cross-legged on the floor. */
const SITTING = { dip: 25 };
/** Smaller, so there's room in the robot's own surface to leave the ground or lie down. */
const ROOM_TO_JUMP = 0.82;
const ROOM_TO_LIE = 0.84;

function dance(t: number): Partial<Pose> {
  const groove = swing(t, 0.9);
  return {
    ...OPEN_HANDS,
    sway: groove * 5,
    dip: 1.5 + beat(t, 1.8) * 4,
    leftHeel: Math.max(0, -groove) * -22,
    rightHeel: Math.max(0, groove) * 22,
    leftShoulder: 82 + groove * 42,
    leftElbow: 52 - groove * 30,
    rightShoulder: -82 + groove * 42,
    rightElbow: -52 - groove * 30,
    tilt: groove * 8,
    // One turn in the middle, and one to finish.
    face: Math.cos((ease(t, 3.6, 4.5) + ease(t, 7.4, 8.3)) * 2 * Math.PI),
    leftBrow: 2,
    rightBrow: 2,
  };
}

function jump(t: number): Partial<Pose> {
  const moment = t % 1;
  const flying = moment > 0.3 && moment < 0.78;
  const share = (moment - 0.3) / 0.48;
  const crouch = flying ? 0 : 9 * Math.sin(Math.PI * (moment <= 0.3 ? moment / 0.3 : (moment - 0.78) / 0.22));
  return {
    ...OPEN_HANDS,
    size: ROOM_TO_JUMP,
    lift: flying ? 27 * 4 * share * (1 - share) : 0,
    dip: crouch,
    leftLoose: flying ? 1 : 0,
    rightLoose: flying ? 1 : 0,
    leftHip: 26,
    leftKnee: -44,
    rightHip: -26,
    rightKnee: 44,
    leftShoulder: flying ? 138 : 24,
    rightShoulder: flying ? -138 : -24,
    leftBrow: 3,
    rightBrow: 3,
    jaw: flying ? 0.7 : 0,
  };
}

function roll(t: number): Partial<Pose> {
  // Head over heels to one side and back again.
  const there = ease(t, 0.3, 1.5) - ease(t, 1.8, 3);
  return {
    ...HANDS_TOGETHER,
    size: 0.72,
    turnover: there * 360,
    shift: -12 + there * 24,
    leftLoose: 1,
    rightLoose: 1,
    leftHip: 62,
    leftKnee: -128,
    rightHip: -62,
    rightKnee: 128,
    leftBrow: 2,
    rightBrow: 2,
  };
}

function box(t: number): Partial<Pose> {
  const left = Math.max(0, swing(t, 1.1)) ** 2;
  const right = Math.max(0, -swing(t, 1.1)) ** 2;
  return {
    // Guard up by the chin; each punch opens the arm out to its side.
    leftShoulder: -6 + left * 94,
    leftElbow: -140 + left * 136,
    rightShoulder: 6 - right * 94,
    rightElbow: 140 - right * 136,
    sway: (right - left) * 4,
    dip: 2 + beat(t, 2.2) * 2,
    turn: (right - left) * 0.7,
    leftBrow: -2,
    rightBrow: -2,
    worry: -0.8,
    smile: 0.2,
    jaw: Math.max(left, right) * 0.3,
  };
}

function starJumps(t: number): Partial<Pose> {
  const out = beat(t, 1);
  return {
    ...OPEN_HANDS,
    size: 0.88,
    lift: beat(t, 2) * 7,
    leftLoose: 1,
    rightLoose: 1,
    leftHip: out * 30,
    rightHip: out * -30,
    leftShoulder: 14 + out * 120,
    rightShoulder: -14 - out * 120,
    jaw: out * 0.25,
    leftBrow: 1,
    rightBrow: 1,
  };
}

function stretch(t: number): Partial<Pose> {
  const up = ease(t, 0.2, 1.4) - ease(t, 4.8, 5.8);
  const yawning = t < 3.4;
  return {
    leftShoulder: 14 + up * 136,
    leftElbow: -8 + up * 26,
    rightShoulder: -14 - up * 136,
    rightElbow: 8 - up * 26,
    sway: up * swing(t, 0.3) * 5,
    tilt: up * swing(t, 0.3) * 10,
    lids: up > 0.6 && yawning ? 1 : 0,
    jaw: yawning ? up * 0.9 : 0,
    smile: 0.7,
  };
}

function bow(t: number): Partial<Pose> {
  const down = ease(t, 0.2, 1) - ease(t, 2, 2.8);
  return {
    ...OPEN_HANDS,
    nod: down * 13,
    dip: down * 4,
    lids: down > 0.4 ? 1 : 0,
    leftShoulder: 14 + down * 46,
    rightShoulder: -22,
    rightElbow: 104,
    smile: 0.8,
  };
}

function eat(t: number): Partial<Pose> {
  const bite = beat(t, 0.5);
  return {
    rightShoulder: -30 + bite * 42,
    rightElbow: 100 + bite * 48,
    // A bite, then chewing.
    jaw: bite > 0.8 ? 0.8 : beat(t, 2.6) * 0.22,
    tilt: bite * 3,
    eyeX: 1,
    eyeY: 2 - bite,
  };
}

function drink(t: number): Partial<Pose> {
  const sip = ease(t, 0.4, 1.4) - ease(t, 4.2, 5.2);
  return {
    rightShoulder: -34 + sip * 46,
    rightElbow: 96 + sip * 52,
    tilt: sip * -7,
    lids: sip > 0.9 ? 1 : 0,
    eyeY: 2 - sip,
    smile: 0.8,
  };
}

/** Every activity's act. */
export const ACTS: Record<Activity, Act> = {
  dance: { seconds: 9, props: ['notes'], pose: dance },
  sing: {
    seconds: 45,
    sung: true,
    props: ['notes'],
    pose: (t) => ({
      ...OPEN_HANDS,
      sway: swing(t, 0.4) * 4,
      dip: beat(t, 0.8) * 1.2,
      tilt: swing(t, 0.4) * 7,
      // One arm out to the audience, a hand on the heart.
      leftShoulder: 62 + swing(t, 0.2) * 26,
      leftElbow: 44,
      rightShoulder: -22,
      rightElbow: 104,
      lids: beat(t, 0.2) > 0.72 ? 1 : 0,
      leftBrow: 3,
      rightBrow: 3,
    }),
  },
  jump: { seconds: 4, pose: jump },
  roll: { seconds: 3.4, pose: roll },
  sleep: {
    seconds: 60,
    restful: true,
    props: ['zzz'],
    pose: (t) => ({
      ...HANDS_TOGETHER,
      size: ROOM_TO_LIE,
      turnover: -90,
      rightShoulder: -20 + swing(t, 0.22) * 3,
      tilt: 5 + swing(t, 0.22) * 1.5,
      lids: 1,
      smile: 0.4,
      jaw: beat(t, 0.22) * 0.16,
    }),
  },
  wave: {
    seconds: 3.5,
    pose: (t) => ({
      rightShoulder: -112,
      rightElbow: -34 + swing(t, 1.5) * 24,
      rightHand: 1,
      tilt: -5,
      sway: -1.6,
      leftBrow: 2,
      rightBrow: 2,
    }),
  },
  bow: { seconds: 3.2, pose: bow },
  clap: {
    seconds: 4,
    pose: (t) => ({
      ...OPEN_HANDS,
      leftShoulder: 20 + beat(t, 2.4) * 16,
      leftElbow: -84 + beat(t, 2.4) * 16,
      rightShoulder: -20 - beat(t, 2.4) * 16,
      rightElbow: 84 - beat(t, 2.4) * 16,
      dip: beat(t, 2.4),
      tilt: swing(t, 0.6) * 4,
      leftBrow: 2,
      rightBrow: 2,
      jaw: 0.35,
    }),
  },
  cheer: {
    seconds: 4,
    pose: (t) => ({
      size: 0.9,
      lift: beat(t, 1.8) * 9,
      leftShoulder: 128 + swing(t, 1.8) * 14,
      leftElbow: 14,
      rightShoulder: -128 - swing(t, 1.8) * 14,
      rightElbow: -14,
      tilt: swing(t, 0.9) * 5,
      leftBrow: 3,
      rightBrow: 3,
      jaw: 0.8,
    }),
  },
  laugh: {
    seconds: 4,
    pose: (t) => ({
      ...HANDS_TOGETHER,
      dip: 2 + beat(t, 3.2) * 3,
      nod: beat(t, 3.2) * 2,
      tilt: swing(t, 0.5) * 8,
      lids: 1,
      jaw: 0.6 + beat(t, 3.2) * 0.4,
      leftBrow: 2,
      rightBrow: 2,
    }),
  },
  cry: {
    seconds: 5,
    props: ['tears'],
    pose: (t) => ({
      leftShoulder: -10,
      leftElbow: -150 + swing(t, 1.6) * 6,
      rightShoulder: 10,
      rightElbow: 150 + swing(t, 1.6) * 6,
      dip: 2 + beat(t, 1.6) * 1.5,
      nod: 3 + beat(t, 1.6) * 2,
      tilt: swing(t, 0.4) * 4,
      eyeY: 2,
      worry: 1,
      smile: -1,
    }),
  },
  exercise: { seconds: 8, pose: starJumps },
  stretch: { seconds: 6, pose: stretch },
  spin: {
    seconds: 3.6,
    pose: (t) => ({
      ...OPEN_HANDS,
      face: Math.cos(ease(t, 0.3, 3.2) * 6 * Math.PI),
      leftShoulder: 78,
      leftElbow: 8,
      rightShoulder: -78,
      rightElbow: -8,
      dip: 1,
    }),
  },
  sit: {
    seconds: 30,
    pose: (t) => ({
      ...SITTING,
      leftShoulder: 26,
      leftElbow: -34,
      rightShoulder: -26,
      rightElbow: 34,
      tilt: swing(t, 0.1) * 4,
    }),
  },
  run: { seconds: 6, running: 190, pose: () => ({}) },
  swim: {
    seconds: 8,
    props: ['water'],
    pose: (t) => ({
      ...OPEN_HANDS,
      size: ROOM_TO_LIE,
      // Tipped over, half under water; the arms reach past the head in turn.
      turnover: 66 + swing(t, 0.5) * 5,
      lift: 8 + swing(t, 0.5) * 4,
      leftShoulder: 90 + swing(t, 0.8) * 78,
      leftElbow: 12,
      rightShoulder: -90 + swing(t, 0.8) * 78,
      rightElbow: -12,
      leftLoose: 1,
      rightLoose: 1,
      leftHip: swing(t, 2) * 16,
      rightHip: swing(t, 2) * 16,
      jaw: beat(t, 0.4) * 0.4,
    }),
  },
  box: { seconds: 6, pose: box },
  yoga: {
    seconds: 12,
    pose: (t) => ({
      ...OPEN_HANDS,
      // Tree pose: one foot against the other knee, arms raised.
      sway: -3 + swing(t, 0.25) * 0.8,
      rightLoose: 1,
      rightHip: -58,
      rightKnee: 118,
      leftShoulder: 138,
      leftElbow: 22,
      rightShoulder: -138,
      rightElbow: -22,
      tilt: swing(t, 0.25) * 2,
      lids: t > 2 && t < 10 ? 1 : 0,
      smile: 0.6,
    }),
  },
  meditate: {
    seconds: 45,
    restful: true,
    pose: (t) => ({
      ...OPEN_HANDS,
      dip: SITTING.dip + swing(t, 0.15) * 0.6,
      leftShoulder: 34,
      leftElbow: -22,
      rightShoulder: -34,
      rightElbow: 22,
      lids: 1,
      smile: 0.5,
    }),
  },
  eat: { seconds: 7, props: ['apple'], pose: eat },
  drink: { seconds: 6, props: ['cup'], pose: drink },
  read: {
    seconds: 20,
    props: ['book'],
    pose: (t) => ({
      ...HANDS_TOGETHER,
      leftShoulder: 30,
      rightShoulder: -30,
      nod: 2,
      tilt: 2,
      eyeX: swing(t, 0.35) * 2.4,
      eyeY: 3,
      smile: 0.5,
    }),
  },
  work: {
    seconds: 15,
    props: ['laptop'],
    pose: (t) => ({
      ...SITTING,
      leftShoulder: 30,
      leftElbow: -78 + swing(t, 3) * 6,
      rightShoulder: -30,
      rightElbow: 78 + swing(t, 3.4) * 6,
      nod: 2,
      eyeX: swing(t, 0.4) * 1.8,
      eyeY: 3,
      leftBrow: -1,
      rightBrow: -1,
      smile: 0.3,
    }),
  },
  play_guitar: {
    seconds: 10,
    props: ['guitar', 'notes'],
    pose: (t) => ({
      leftShoulder: 52,
      leftElbow: 58 + swing(t, 0.5) * 8,
      rightShoulder: -30,
      rightElbow: 78 + swing(t, 2.4) * 16,
      sway: swing(t, 0.6) * 3,
      dip: beat(t, 1.2) * 2,
      tilt: swing(t, 0.6) * 8,
      lids: beat(t, 0.15) > 0.6 ? 1 : 0,
      rightHeel: beat(t, 1.2) * 14,
    }),
  },
};

/**
 * The whole body at a moment of an act.
 *
 * @param act - The act.
 * @param seconds - Since it began.
 * @returns The pose.
 */
export function actPose(act: Act, seconds: number): Pose {
  return { ...REST, ...act.pose(seconds) };
}
