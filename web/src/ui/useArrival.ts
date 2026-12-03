/**
 * Whether something just took a skeleton's place: true for a moment after `isReady` turns true, so its rows rise in
 * one after another (look.ts's RISE), and never for what was there when the component first drew, nor again as it's
 * searched or sorted.
 */

import { useEffect, useRef, useState } from "preact/hooks";

const ARRIVING_MS = 900;

/** True for ARRIVING_MS after `isReady` turns from false to true. */
export function useArrival(isReady: boolean): boolean {
  const wasReady = useRef(isReady);
  const [isArriving, setArriving] = useState(false);
  useEffect(() => {
    if (!isReady || wasReady.current) {
      wasReady.current = isReady;
      return;
    }
    wasReady.current = true;
    setArriving(true);
    const timer = setTimeout(() => setArriving(false), ARRIVING_MS);
    return () => clearTimeout(timer);
  }, [isReady]);
  return isArriving;
}
