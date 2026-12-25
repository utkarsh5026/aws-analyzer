import { useEffect, useState } from "preact/hooks";
import { followTest, LabError, type TestSummary } from "../api";
import { applyEvent, EMPTY_TEST, type Test } from "../test";

const RETRY_MS = 1500;
const CLOCK_MS = 200;

export interface Followed {
  test: Test;
  about: TestSummary | null;
  problem: string;
  /** Seconds since the test started, moving while it runs. */
  now: number;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A test followed as it happens: asks for the events it hasn't got, again and again until it ends. */
export function useTest(id: string): Followed {
  const [test, setTest] = useState(EMPTY_TEST);
  const [about, setAbout] = useState<{ summary: TestSummary; readAt: number } | null>(null);
  const [problem, setProblem] = useState("");
  const [clock, setClock] = useState(Date.now);

  useEffect(() => {
    const leaving = new AbortController();
    const follow = async () => {
      let count = 0;
      while (!leaving.signal.aborted) {
        try {
          const { test: summary, events } = await followTest(id, count, leaving.signal);
          count += events.length;
          setAbout({ summary, readAt: Date.now() });
          setTest((before) => events.reduce(applyEvent, before));
          setProblem("");
          if (events.at(-1)?.kind === "ended" || (summary.state !== "running" && !events.length)) return;
        } catch (error) {
          if (leaving.signal.aborted) return;
          setProblem((error as Error).message);
          if (error instanceof LabError && error.status === 404) return;
          await wait(RETRY_MS);
        }
      }
    };
    follow();
    return () => leaving.abort();
  }, [id]);

  const isRunning = about?.summary.state === "running" && test.state === "running";
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => setClock(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, [isRunning]);

  const elapsed = about ? about.summary.seconds + (isRunning ? Math.max(0, clock - about.readAt) / 1000 : 0) : 0;
  return { test, about: about?.summary ?? null, problem, now: test.endedAt ?? elapsed };
}
