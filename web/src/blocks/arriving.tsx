/**
 * A report that has just come in arrives: its blocks rise one after another, its cards' numbers count up and its bars
 * grow (styles/motion.css). Only once: going back to a report already seen shows it as it was left.
 */

import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import { readCount, writeCount } from "../lib/countText";
import { useCountUp } from "../ui/useCountUp";

const ARRIVING_MS = 1300;
const seen = new WeakSet<object>();

/** Whether the report being drawn has just come in. */
export const ArrivingContext = createContext(false);

/** True for a moment when `report` is first drawn, and never again for the same report. */
export function useFirstShown(report: object): boolean {
  const [isArriving, setArriving] = useState(() => !seen.has(report));
  useEffect(() => {
    seen.add(report);
  }, [report]);
  useEffect(() => {
    if (!isArriving) return;
    const timer = setTimeout(() => setArriving(false), ARRIVING_MS);
    return () => clearTimeout(timer);
  }, []);
  return isArriving;
}

function Counting({ text }: { text: string }) {
  const count = readCount(text);
  const value = useCountUp(count?.value ?? 0);
  return <>{count ? writeCount(count, value) : text}</>;
}

/** A card's value: its number counts up as its report arrives, and is simply there in one seen before. */
export function CardValue({ text }: { text: string }) {
  const isArriving = useContext(ArrivingContext);
  const [counts] = useState(isArriving);
  if (!counts) return text;
  return <Counting text={text} />;
}
