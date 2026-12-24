/**
 * Nim's house on its cloud, in the layers its show moves by themselves: the house with its window dark and its doorway
 * open, the light inside with the chimney's smoke, and the door, which is drawn over Nim so it can shut behind it.
 */

import type { ComponentChildren, CSSProperties, Ref } from "preact";
import { HOUSE, type HousePlace } from "../../../lib/homeShow";

const WOOD = "#7a3d14";
const DOORWAY = "M90 312V222Q90 184 130 184T170 222V312Z";

interface LayerProps {
  place: HousePlace;
  box: Ref<SVGSVGElement>;
  children?: ComponentChildren;
}

/** One layer of the house, below the screen until it's raised. */
function Layer({ place, box, children }: LayerProps) {
  const style: CSSProperties = { left: `${place.left}px`, top: `${place.top}px`, translate: `0 ${HOUSE.height}px` };
  return (
    <svg
      ref={box}
      class="aa-home-house"
      style={style}
      width={HOUSE.width}
      height={HOUSE.height}
      viewBox={`0 0 ${HOUSE.width} ${HOUSE.height}`}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function Walls(props: LayerProps) {
  return (
    <Layer {...props}>
      <ellipse cx="280" cy="352" rx="262" ry="62" fill="#cfe4f3" />
      <path
        d="M36 352C-4 340 4 292 58 300 78 268 130 280 142 294H430C450 268 508 276 514 304 562 300 570 342 530 354 520 396 440 402 410 388 370 412 290 408 268 392 220 412 130 408 112 386 70 398 32 384 36 352Z"
        fill="#fffdf9"
        stroke="#7fa9c8"
        stroke-width="4"
      />

      <path
        d="M60 372Q100 390 140 380M300 390Q350 398 396 380"
        stroke="#cfe4f3"
        stroke-width="7"
        fill="none"
        stroke-linecap="round"
      />

      <path d="M232 66V24h34v70" fill="#c9462f" stroke="#7a3d14" stroke-width="4" />
      <path d="M226 24h46" stroke="#7a3d14" stroke-width="9" stroke-linecap="round" />

      <path d="M62 140H298V312H62Z" fill="#ffe2b0" stroke="#7a3d14" stroke-width="4" />
      <path d="M62 140H298V166L62 176Z" fill="#f3c27c" />

      <path
        d="M34 150Q40 136 60 120L166 26Q180 16 194 26L300 120Q320 136 326 150 326 158 316 158H44Q34 158 34 150Z"
        fill="#ff6f59"
        stroke="#7a3d14"
        stroke-width="4"
      />
      <path
        d="M58 142q14 12 28 0 14 12 28 0 14 12 28 0 14 12 28 0 14 12 28 0 14 12 28 0 14 12 28 0 14 12 28 0 14 12 24 0"
        fill="none"
        stroke="#c9462f"
        stroke-width="4"
      />

      <circle cx="180" cy="86" r="21" fill="#3b5488" stroke="#7a3d14" stroke-width="4" />
      <path d="M180 66v40M160 86h40" stroke="#7a3d14" stroke-width="3" />

      <path d="M90 312V222Q90 184 130 184T170 222V312Z" fill="#5a2f14" />

      <rect x="196" y="204" width="78" height="62" rx="6" fill="#31436b" stroke="#7a3d14" stroke-width="4" />

      <path d="M188 278h94v16q-47 10-94 0Z" fill="#7a3d14" />

      <g fill="#2f8f7f">
        <circle cx="204" cy="274" r="9" />
        <circle cx="236" cy="271" r="10" />
        <circle cx="266" cy="274" r="9" />
      </g>
      <g fill="#ff5b4d">
        <circle cx="220" cy="268" r="6" />
        <circle cx="252" cy="267" r="6" />
      </g>
      <path d="M508 312V262" stroke="#7a3d14" stroke-width="6" />
      <path d="M480 262V240q0-14 14-14h30q14 0 14 14v22Z" fill="#3b5488" stroke="#1d2a4a" stroke-width="4" />
      <path d="M526 226v-16h13" stroke="#ff5b4d" stroke-width="6" fill="none" />
      <path d="M490 247q14 9 26 0" stroke="#ff9900" stroke-width="4" fill="none" stroke-linecap="round" />
    </Layer>
  );
}

interface LightsProps extends LayerProps {
  glow: Ref<SVGGElement>;
  smoke: Ref<SVGGElement>;
}

export function Lights({ glow, smoke, ...layer }: LightsProps) {
  return (
    <Layer {...layer}>
      <path d={DOORWAY} fill="#ffc233" />
      <g ref={glow}>
        <rect x="198" y="206" width="74" height="58" rx="5" fill="#ffd75e" />
        <path d="M235 206v58M198 235h74" stroke={WOOD} stroke-width="4" />
      </g>
      <g ref={smoke}>
        <circle class="aa-home-smoke" cx="249" cy="8" r="11" fill="#fffdf9" stroke="#7fa9c8" stroke-width="3" />
      </g>
    </Layer>
  );
}

export function Door({ door, ...layer }: LayerProps & { door: Ref<SVGGElement> }) {
  return (
    <Layer {...layer}>
      <g ref={door} class="aa-home-door">
        <path d={DOORWAY} fill="#ff9900" stroke={WOOD} stroke-width="4" />
        <circle cx="130" cy="216" r="12" fill="#ffd75e" stroke={WOOD} stroke-width="3.5" />
        <path d="M110 244v54M130 240v62M150 244v54" stroke="#d97a00" stroke-width="3" />
        <circle cx="156" cy="258" r="5" fill={WOOD} />
      </g>
    </Layer>
  );
}
