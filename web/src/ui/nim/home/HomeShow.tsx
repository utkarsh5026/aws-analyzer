/**
 * Nim going home when the mascot is turned off, and coming back when it's turned on. Going, a house floats up on its
 * cloud, Nim hops out of the page, waves, walks in with its suitcase and shuts the door, and the light goes out. Coming
 * back, the light comes on, the door bursts open and Nim leaps out into confetti, then takes its place on the page.
 *
 * It's played over the page by an actor of its own and stops no click. The switch is kept at once; the show only says
 * when the page's own Nims go and come (`mascotShown`), and turning the switch again cuts it short. It's played by the
 * Appearance menu's switch alone, never as the page loads or under reduced motion.
 */

import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { ACTOR_SIZE, confettiFlights, type HousePlace, placeHouse } from "../../../lib/homeShow";
import type { Mood } from "../../../lib/nim";
import { endHomeShow, homeShow, mascotShown } from "../../../state";
import { Cloudy } from "../Nim";
import { Door, Lights, Walls } from "./House";
import { landOn, leadNim, onceDrawn, popIcons, popNims, roomLeftOfPanel } from "./onPage";
import { type Parts, Stage } from "./stage";

/** What the actor is doing: standing as it did on the page, or one of the parts it plays. */
type Act = { doing: "standing"; mood: Mood } | { doing: "waving" | "walking" | "cheering" | "away" };
type Perform = (act: Act) => void;

const AWAY: Act = { doing: "away" };
const RAYS = Array.from({ length: 12 }, (_, ray) => ray * 30);
const PUFFS = ["left", "right", "high-left", "high-right"];
const CONFETTI = confettiFlights(26);
const CONFETTI_COLOURS = ["#ff9900", "#2f8f7f", "#ff5b4d", "#4d8fb0", "#ffc233", "#a85a26"];

/** How big the actor is beside its drawing: at the door, through it, and as it lands from its leap. */
const AT_DOOR = 0.66;
const INSIDE = 0.58;
const STARTS_AT = 0.45;
const GRAND = 1.25;

/** When each beat of going home begins, in milliseconds. */
const GOING = {
  rise: 60,
  wave: 230,
  hop: 380,
  land: 1000,
  icon: 480,
  walk: 1750,
  open: 2100,
  enter: 2600,
  shut: 2820,
  gone: 3010,
  dark: 3280,
  sink: 3500,
  end: 4080,
};

/** When each beat of coming back begins. */
const COMING = { light: 650, shake: 900, burst: 1330, land: 1960, shut: 2350, hop: 2800, sink: 2950, end: 3750 };
const LAST_HOP = 560;

function playGoing(stage: Stage, place: HousePlace, perform: Perform) {
  const lead = leadNim();
  const leadBox = lead?.element.getBoundingClientRect() ?? null;
  const start = lead?.stands ?? { ...place.yard, scale: 0 };
  stage.stand(start, start.scale);
  perform({ doing: "standing", mood: lead?.mood ?? "" });
  mascotShown.value = false;
  onceDrawn(() => popIcons(leadBox, GOING.icon));

  stage.raiseHouse(GOING.rise);
  stage.cue(GOING.wave, () => perform({ doing: "waving" }));
  stage.crouch(GOING.wave);
  const hopLasts = GOING.land - GOING.hop;
  stage.hop({ from: start, to: place.yard, height: 130, scales: [start.scale, 1], at: GOING.hop, lasts: hopLasts });
  stage.land(GOING.land);

  stage.cue(GOING.walk, () => perform({ doing: "walking" }));
  const walkLasts = GOING.enter - GOING.walk;
  stage.hop({ from: place.yard, to: place.door, height: 0, scales: [1, AT_DOOR], at: GOING.walk, lasts: walkLasts });
  stage.openDoor(GOING.open, 220);
  stage.hop({ from: place.door, to: place.door, height: 0, scales: [AT_DOOR, INSIDE], at: GOING.enter, lasts: 200 });
  stage.shutDoor(GOING.shut);
  stage.cue(GOING.gone, () => perform(AWAY));
  stage.lightsOut(GOING.dark);
  stage.sinkHouse(GOING.sink);
  stage.cue(GOING.end, endHomeShow);
}

/** The page's own Nims come back, and the actor hops to where the leading one stands and becomes it. */
function takeItsPlace(stage: Stage, place: HousePlace, perform: Perform) {
  mascotShown.value = true;
  onceDrawn(() => {
    const lead = leadNim();
    const end = lead?.stands ?? { ...place.yard, scale: 0 };
    popNims(lead);
    if (lead) landOn(lead.element, LAST_HOP);
    stage.hop({ from: place.yard, to: end, height: 150, scales: [GRAND, end.scale], at: 0, lasts: LAST_HOP });
    stage.cue(LAST_HOP, () => perform(AWAY));
  });
}

function playComing(stage: Stage, place: HousePlace, perform: Perform) {
  stage.darken();
  stage.stand(place.door, STARTS_AT);
  stage.raiseHouse(0);
  stage.lightsOn(COMING.light);
  stage.shakeHouse(COMING.shake);

  stage.cue(COMING.burst, () => perform({ doing: "cheering" }));
  stage.openDoor(COMING.burst, 110);
  const leap = { height: 330, at: COMING.burst, lasts: COMING.land - COMING.burst };
  stage.hop({ from: place.door, to: place.yard, scales: [STARTS_AT, GRAND], ...leap });
  stage.somersault(COMING.burst + 20, leap.lasts - 40);
  stage.land(COMING.land);
  stage.celebrate(CONFETTI, COMING.land);
  stage.shutDoor(COMING.shut);

  stage.cue(COMING.hop, () => takeItsPlace(stage, place, perform));
  stage.sinkHouse(COMING.sink);
  stage.cue(COMING.end, endHomeShow);
}

function Suitcase() {
  return (
    <svg class="aa-home-case" width="46" height="36" viewBox="0 0 46 36" aria-hidden="true">
      <path d="M16 10V5q0-3 3-3h8q3 0 3 3v5" fill="none" stroke="#7a3d14" stroke-width="3.5" />
      <rect x="2" y="9" width="42" height="25" rx="5" fill="#ffc233" stroke="#7a3d14" stroke-width="3" />
      <path d="M12 10v23M34 10v23" stroke="#7a3d14" stroke-width="3" />
    </svg>
  );
}

/** The actor as it's drawn for what it's doing. */
function ActorNim({ act }: { act: Act }) {
  if (act.doing === "away") return null;
  if (act.doing === "standing") return <Cloudy mood={act.mood} size={ACTOR_SIZE} isEndless />;
  if (act.doing === "waving") return <Cloudy mood="asking" size={ACTOR_SIZE} isPetted isEndless />;
  if (act.doing === "cheering") return <Cloudy mood="cheering" size={ACTOR_SIZE} isEndless />;
  return (
    <>
      <Cloudy size={ACTOR_SIZE} isEndless />
      <Suitcase />
    </>
  );
}

function Rays({ place, box }: { place: HousePlace; box: { current: SVGSVGElement | null } }) {
  const middle = { left: `${place.yard.x}px`, top: `${place.yard.y - 75}px` };
  return (
    <svg ref={box} class="aa-home-rays" style={middle} viewBox="-210 -210 420 420" aria-hidden="true">
      {RAYS.map((turn) => (
        <path key={turn} d="M-5-100L-20-205H20L5-100Z" transform={`rotate(${turn})`} fill="#ffc233" />
      ))}
    </svg>
  );
}

function childrenOf(box: HTMLDivElement): HTMLElement[] {
  return [...box.children] as HTMLElement[];
}

function Playing({ isArriving }: { isArriving: boolean }) {
  const [place] = useState(() => placeHouse(roomLeftOfPanel(), window.innerHeight));
  const [act, perform] = useState<Act>(AWAY);
  const walls = useRef<SVGSVGElement>(null);
  const lights = useRef<SVGSVGElement>(null);
  const doorLayer = useRef<SVGSVGElement>(null);
  const glow = useRef<SVGGElement>(null);
  const smoke = useRef<SVGGElement>(null);
  const door = useRef<SVGGElement>(null);
  const actor = useRef<HTMLDivElement>(null);
  const size = useRef<HTMLDivElement>(null);
  const turn = useRef<HTMLDivElement>(null);
  const rays = useRef<SVGSVGElement>(null);
  const puffs = useRef<HTMLDivElement>(null);
  const confetti = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const parts = {
      walls: walls.current,
      lights: lights.current,
      doorLayer: doorLayer.current,
      glow: glow.current,
      smoke: smoke.current,
      door: door.current,
      place: actor.current,
      size: size.current,
      turn: turn.current,
      rays: rays.current,
      puffs: childrenOf(puffs.current as HTMLDivElement),
      confetti: childrenOf(confetti.current as HTMLDivElement),
    } as Parts;
    const stage = new Stage(parts);
    const play = isArriving ? playComing : playGoing;
    const opening = requestAnimationFrame(() => play(stage, place, perform));
    return () => {
      cancelAnimationFrame(opening);
      stage.stop();
    };
  }, [isArriving, place]);

  const feet = { left: `${place.yard.x}px`, top: `${place.yard.y - 8}px` };
  const burst = { left: `${place.yard.x}px`, top: `${place.yard.y - 90}px` };
  return (
    <div class="aa-home-show" aria-hidden="true">
      <Rays place={place} box={rays} />
      <Walls place={place} box={walls} />
      <Lights place={place} box={lights} glow={glow} smoke={smoke} />
      <div ref={actor} class={`aa-home-actor aa-home-${act.doing}`}>
        <div ref={size}>
          <div ref={turn}>
            <ActorNim key={act.doing} act={act} />
          </div>
        </div>
      </div>
      <Door place={place} box={doorLayer} door={door} />
      <div ref={puffs}>
        {PUFFS.map((side) => (
          <i key={side} class="aa-home-puff" style={feet} />
        ))}
      </div>
      <div ref={confetti}>
        {CONFETTI.map((flight, index) => (
          <i
            key={`${flight.x}`}
            class="aa-home-bit"
            style={{ ...burst, background: CONFETTI_COLOURS[index % CONFETTI_COLOURS.length] }}
          />
        ))}
      </div>
    </div>
  );
}

export function HomeShow() {
  const show = homeShow.value;
  return show ? <Playing key={show.number} isArriving={show.isArriving} /> : null;
}
