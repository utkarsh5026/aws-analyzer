/**
 * A service's own small animation, about what the service does: files dropping into a bucket for S3, events waking
 * functions for Lambda, a token walking a workflow for Step Functions (drawings.tsx). It plays for as long as the
 * service is being read, a few rounds where it only greets (a service's page, Home), and again when it's pointed at.
 * Under reduced motion it's a still picture. It says nothing the words beside it don't, so screen readers skip it.
 */

import type { ComponentChildren } from "preact";
import { QUIET, SHINE } from "../look";
import { DRAWINGS, type Piece } from "./drawings";

const PIECE_NAME = /^(\S+)(.*)$/;

function pieceClass(name: string): string {
  return name.replace(PIECE_NAME, "aa-sc-$1$2");
}

function pieceStyle(piece: Piece): Record<string, string> {
  const style: Record<string, string> = {
    left: `${piece.left}px`,
    top: `${piece.top}px`,
    "--aa-wait": `${piece.delay ?? 0}s`,
    "--aa-go-x": `${piece.goX ?? 0}px`,
    "--aa-go-y": `${piece.goY ?? 0}px`,
    "--aa-turn": `${piece.turn ?? 0}deg`,
  };
  if (piece.width) style.width = `${piece.width}px`;
  return style;
}

function Layer({ children, isFront = false }: { children: ComponentChildren; isFront?: boolean }) {
  return (
    <svg
      class={isFront ? "aa-sc-front" : "aa-sc-behind"}
      viewBox="0 0 148 84"
      width="148"
      height="84"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

interface SceneProps {
  /** The service's key in the catalog. */
  service: string;
  /** Whether it plays until it's taken away (something is being read), rather than a few rounds. */
  isWorking?: boolean;
}

/** The service's scene, or nothing for a service that has none. */
export function Scene({ service, isWorking = false }: SceneProps) {
  const drawing = DRAWINGS[service];
  if (!drawing) return null;
  return (
    <div class={`aa-scene aa-scene-${service}${isWorking ? " aa-working" : ""}`} aria-hidden="true">
      <Layer>{drawing.behind}</Layer>
      {drawing.pieces.map((piece, index) => (
        <span key={index} class={pieceClass(piece.name)} style={pieceStyle(piece)}>
          {piece.text}
        </span>
      ))}
      {drawing.front ? <Layer isFront>{drawing.front}</Layer> : null}
    </div>
  );
}

/** What a page shows while it reads a service: the service's scene at work, and what's being read in words. */
export function Waiting({ service, children }: { service: string; children: ComponentChildren }) {
  return (
    <div class="aa-waiting-scene tw:flex tw:flex-col tw:items-center tw:gap-3 tw:py-9 tw:px-4 tw:text-center">
      <Scene service={service} isWorking />
      <p class={`${QUIET} tw:m-0`}>
        <span class={SHINE}>{children}</span>
      </p>
    </div>
  );
}
