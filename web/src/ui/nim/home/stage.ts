/**
 * The stage Nim's way home and back is played on: the parts HomeShow.tsx drew, the moves each can make, and a clock
 * that says when. Only translate, scale, rotate and opacity move. Stopping it leaves nothing running.
 */

import { arcBetween, HOUSE, type Point } from "../../../lib/homeShow";

export interface Parts {
  walls: SVGSVGElement;
  lights: SVGSVGElement;
  doorLayer: SVGSVGElement;
  glow: SVGGElement;
  smoke: SVGGElement;
  door: SVGGElement;
  /** The actor's place, size and turns, a box each. */
  place: HTMLDivElement;
  size: HTMLDivElement;
  turn: HTMLDivElement;
  rays: SVGSVGElement;
  puffs: HTMLElement[];
  confetti: HTMLElement[];
}

export interface Hop {
  from: Point;
  to: Point;
  height: number;
  scales: [number, number];
  at: number;
  lasts: number;
}

export const SPRING = "cubic-bezier(.25,1.45,.45,1)";
const RISE = "cubic-bezier(.2,1.25,.4,1)";
const FAST_IN = "cubic-bezier(.6,0,.9,.5)";
const FAST_OUT = "cubic-bezier(.1,.7,.3,1)";
const OPEN = "scaleX(.1)";
const SHUT = "scaleX(1)";
const SHAKES = [0, -5, 6, -6, 7, -7, 5, 0];
/** The actor's middle, from its feet: what it somersaults round. */
const MIDDLE = "0 -68px";
const PUFF_SIDES = [-1, 1, -0.62, 0.62];

function at(point: Point): string {
  return `${point.x}px ${point.y}px`;
}

export class Stage {
  private readonly moves: Animation[] = [];
  private readonly cues: number[] = [];

  constructor(private readonly parts: Parts) {}

  cue(when: number, act: () => void) {
    this.cues.push(window.setTimeout(act, when));
  }

  stop() {
    for (const cue of this.cues) window.clearTimeout(cue);
    for (const move of this.moves) move.cancel();
  }

  move(part: Element, frames: Keyframe[], when: number, lasts: number, easing = "ease-in-out") {
    this.moves.push(part.animate(frames, { delay: when, duration: lasts, easing, fill: "forwards" }));
  }

  private moveHouse(frames: Keyframe[], when: number, lasts: number, easing: string) {
    for (const layer of [this.parts.walls, this.parts.lights, this.parts.doorLayer]) {
      this.move(layer, frames, when, lasts, easing);
    }
  }

  raiseHouse(when: number) {
    this.moveHouse([{ translate: `0 ${HOUSE.height}px` }, { translate: "0 0" }], when, 620, RISE);
  }

  sinkHouse(when: number) {
    const frames = [
      { translate: "0 0" },
      { translate: "0 -14px", offset: 0.25 },
      { translate: `0 ${HOUSE.height + 50}px` },
    ];
    this.moveHouse(frames, when, 560, "ease-in");
  }

  shakeHouse(when: number) {
    const frames = SHAKES.map((x, index) => ({ translate: `${x}px ${index % 2 ? -5 : 0}px` }));
    this.moveHouse(frames, when, 420, "linear");
  }

  openDoor(when: number, lasts: number) {
    this.move(this.parts.door, [{ transform: SHUT }, { transform: OPEN }], when, lasts, FAST_OUT);
  }

  shutDoor(when: number) {
    this.move(this.parts.door, [{ transform: OPEN }, { transform: SHUT }], when, 180, FAST_IN);
  }

  /** The house as it is with nobody home: the window dark, the fire out. */
  darken() {
    this.parts.glow.style.opacity = "0";
    this.parts.smoke.style.opacity = "0";
  }

  lightsOut(when: number) {
    for (const part of [this.parts.glow, this.parts.smoke]) this.move(part, [{ opacity: 1 }, { opacity: 0 }], when, 90);
  }

  lightsOn(when: number) {
    this.move(this.parts.glow, [{ opacity: 0 }, { opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], when, 220);
    this.move(this.parts.smoke, [{ opacity: 0 }, { opacity: 1 }], when, 220);
  }

  /** Puts the actor somewhere at once. */
  stand(where: Point, scale: number) {
    this.parts.place.style.translate = at(where);
    this.parts.size.style.scale = String(scale);
  }

  hop({ from, to, height, scales, at: when, lasts }: Hop) {
    const places = arcBetween(from, to, height).map((point) => ({ translate: at(point) }));
    this.move(this.parts.place, places, when, lasts, "linear");
    this.move(this.parts.size, [{ scale: scales[0] }, { scale: scales[1] }], when, lasts);
  }

  crouch(when: number) {
    this.move(this.parts.turn, [{ scale: "1 1" }, { scale: "1.12 .82" }], when, 130);
    this.move(this.parts.turn, [{ scale: ".9 1.12" }, { scale: "1 1" }], when + 130, 320);
  }

  somersault(when: number, lasts: number) {
    const frames = [
      { rotate: "0deg", transformOrigin: MIDDLE },
      { rotate: "360deg", transformOrigin: MIDDLE },
    ];
    this.move(this.parts.turn, frames, when, lasts);
  }

  /** The actor comes down hard: it squashes and springs back, and dust flies from its feet. */
  land(when: number) {
    this.move(this.parts.turn, squashed(), when, 420, "ease-out");
    this.parts.puffs.forEach((puff, index) => {
      const side = PUFF_SIDES[index % PUFF_SIDES.length] ?? 1;
      const isHigh = index > 1;
      const frames = [
        { translate: "0 0", scale: 0.4, opacity: 1 },
        { translate: `${side * 120}px ${isHigh ? -34 : -8}px`, scale: 1, opacity: 0 },
      ];
      this.move(puff, frames, when, 520, FAST_OUT);
    });
  }

  celebrate(flights: Point[], when: number) {
    const rays = [
      { opacity: 0, scale: 0.4, rotate: "0deg" },
      { opacity: 0.5, scale: 1, offset: 0.2 },
      { opacity: 0.5, offset: 0.75 },
      { opacity: 0, scale: 1.05, rotate: "50deg" },
    ];
    this.move(this.parts.rays, rays, when, 1250, "linear");
    this.parts.confetti.forEach((bit, index) => {
      const flight = flights[index];
      if (!flight) return;
      const frames = [
        { translate: "0 0", opacity: 1, scale: 0.4, easing: FAST_OUT },
        { translate: at(flight), opacity: 1, scale: 1, rotate: "240deg", offset: 0.42, easing: "ease-in" },
        { translate: `${flight.x * 1.15}px ${flight.y + 260}px`, opacity: 0, scale: 0.8, rotate: "620deg" },
      ];
      this.move(bit, frames, when, 1500 + (index % 5) * 90, "linear");
    });
  }
}

export function squashed(): Keyframe[] {
  return [{ scale: "1 1" }, { scale: "1.24 .72", offset: 0.25 }, { scale: ".92 1.1", offset: 0.6 }, { scale: "1 1" }];
}
