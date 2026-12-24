import { describe, expect, it } from "vitest";
import { ACTOR_SIZE, arcBetween, confettiFlights, moodOfClasses, placeHouse, standingAt } from "./homeShow";

describe("placeHouse", () => {
  it("stands at the bottom, in the middle of the room left of an open panel", () => {
    const place = placeHouse(804, 800);
    expect(place.left).toBe(122);
    expect(place.top).toBe(408);
    expect(place.door).toEqual({ x: 252, y: 718 });
  });

  it("never starts off the screen", () => {
    expect(placeHouse(300, 200)).toMatchObject({ left: 0, top: 0 });
  });
});

describe("standingAt", () => {
  it("is the middle of the box's bottom edge, scaled from the actor's size", () => {
    expect(standingAt({ left: 100, bottom: 400, width: ACTOR_SIZE / 2 })).toEqual({ x: 130, y: 400, scale: 0.5 });
  });
});

describe("arcBetween", () => {
  it("starts and ends where it's told, and is highest in the middle", () => {
    const arc = arcBetween({ x: 0, y: 100 }, { x: 140, y: 100 }, 50);
    expect(arc[0]).toEqual({ x: 0, y: 100 });
    expect(arc.at(-1)).toEqual({ x: 140, y: 100 });
    expect(Math.min(...arc.map((point) => point.y))).toBe(50);
    expect(arc[7]).toEqual({ x: 70, y: 50 });
  });
});

describe("confettiFlights", () => {
  it("throws every piece up, to both sides", () => {
    const flights = confettiFlights(26);
    expect(flights).toHaveLength(26);
    expect(flights.every((flight) => flight.y < 0)).toBe(true);
    expect(flights[0]?.x).toBeGreaterThan(0);
    expect(flights.at(-1)?.x).toBeLessThan(0);
  });
});

describe("moodOfClasses", () => {
  it("reads the mood a Nim is drawn in, and takes any other word as calm", () => {
    expect(moodOfClasses("aa-nim aa-is-flopped aa-dressed")).toBe("flopped");
    expect(moodOfClasses("aa-nim aa-is-calm aa-small")).toBe("");
    expect(moodOfClasses("aa-nim")).toBe("");
  });
});
