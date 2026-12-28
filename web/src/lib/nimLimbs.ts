/**
 * How Nim's arms and legs bend: each is two bones and two joints, and an arm's pose is said by where its hand goes.
 * Angles are in degrees from hanging straight down, positive away from the body, the same for both sides (Limbs.tsx
 * mirrors them). Pure, so the poses are tested here.
 */

import type { Mood } from "./nim";

/** A limb's bend: the shoulder or hip, then the elbow or knee on top of it. */
export interface Bend {
  root: number;
  joint: number;
}

/** A point beside a limb's root: how far away from the body, and how far down, on Nim's 120-unit grid. */
export interface Reach {
  out: number;
  down: number;
}

/** The arm's two bones, the second as far as the middle of the hand. */
export const UPPER_ARM = 15;
export const FOREARM = 17;
const ARM_MOST = UPPER_ARM + FOREARM - 0.01;
const ARM_LEAST = FOREARM - UPPER_ARM + 0.01;

const inDegrees = (radians: number) => (radians * 180) / Math.PI;

/** The bend that puts the hand at `to`, or as near as the arm goes: the elbow away from the body, or low beside it. */
export function bendTo(to: Reach, elbow: "out" | "low"): Bend {
  const distance = Math.min(Math.max(Math.hypot(to.out, to.down), ARM_LEAST), ARM_MOST);
  const cosine = (distance ** 2 - UPPER_ARM ** 2 - FOREARM ** 2) / (2 * UPPER_ARM * FOREARM);
  const joint = Math.acos(cosine) * (elbow === "low" ? 1 : -1);
  const lean = Math.atan2(FOREARM * Math.sin(joint), UPPER_ARM + FOREARM * Math.cos(joint));
  return { root: inDegrees(Math.atan2(to.out, to.down) - lean), joint: inDegrees(joint) };
}

/** Where a bend puts the hand. */
export function handAt({ root, joint }: Bend): Reach {
  const upper = (root * Math.PI) / 180;
  const fore = ((root + joint) * Math.PI) / 180;
  return {
    out: UPPER_ARM * Math.sin(upper) + FOREARM * Math.sin(fore),
    down: UPPER_ARM * Math.cos(upper) + FOREARM * Math.cos(fore),
  };
}

export type Grip = "fist" | "open";

export interface Stance {
  /** The free arm, and how its hand is held. */
  arm: Bend;
  grip: Grip;
  /** The arm with the magnifying glass. */
  lensArm: Bend;
  /** The free arm's leg, and the other. */
  legs: [Bend, Bend];
}

/** The glass held up to the eye. */
export const LENS_UP = bendTo({ out: 22, down: -4 }, "low");

/** The watering can held out over the plant. */
export const WATERING = bendTo({ out: 26, down: -21 }, "low");

const STANDING: Bend = { root: 5, joint: -5 };
const SITTING: Bend = { root: 76, joint: 8 };
const KNOCK_KNEED: Bend = { root: -5, joint: 17 };
const BRACED: Bend = { root: 24, joint: -16 };

const AT_EASE: Stance = {
  arm: bendTo({ out: 9, down: 27 }, "out"),
  grip: "fist",
  lensArm: LENS_UP,
  legs: [STANDING, STANDING],
};

/** What differs from standing with an arm at its side, for each mood. */
const STANCES: Partial<Record<Mood, Partial<Stance>>> = {
  thinking: { arm: bendTo({ out: -13, down: 1 }, "out") },
  asking: { arm: bendTo({ out: 30, down: -18 }, "low") },
  waiting: { arm: { root: 25, joint: 100 } },
  napping: {
    arm: bendTo({ out: 14, down: 20 }, "out"),
    lensArm: bendTo({ out: 22, down: 21 }, "out"),
    legs: [SITTING, SITTING],
  },
  cheering: {
    arm: bendTo({ out: 34, down: -26 }, "low"),
    lensArm: bendTo({ out: 34, down: -24 }, "low"),
    legs: [BRACED, BRACED],
  },
  relieved: {
    arm: bendTo({ out: 28, down: -14 }, "low"),
    lensArm: bendTo({ out: 20, down: 6 }, "low"),
  },
  worried: { arm: bendTo({ out: 30, down: -18 }, "low") },
  flopped: {
    arm: bendTo({ out: 36, down: -14 }, "low"),
    lensArm: bendTo({ out: 30, down: -4 }, "low"),
    legs: [SITTING, SITTING],
  },
  puzzled: { arm: bendTo({ out: 29, down: 0 }, "low"), legs: [STANDING, KNOCK_KNEED] },
  empty: {
    arm: bendTo({ out: 40, down: -12 }, "low"),
    grip: "open",
    lensArm: bendTo({ out: 38, down: -10 }, "low"),
  },
  locked: { arm: bendTo({ out: 30, down: 2 }, "low"), legs: [BRACED, BRACED] },
  offline: { arm: bendTo({ out: 16, down: 11 }, "low"), legs: [KNOCK_KNEED, STANDING] },
};

const PETTED: Partial<Stance> = {
  arm: bendTo({ out: 30, down: -30 }, "low"),
  grip: "open",
};

/** How Nim stands, or sits, in a mood; petted, its free arm goes up whatever its weather. */
export function stanceOf(mood: Mood, isPetted = false): Stance {
  return { ...AT_EASE, ...STANCES[mood], ...(isPetted ? PETTED : {}) };
}
