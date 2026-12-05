import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followJobEvents, SILENT_MS } from "./events";

vi.mock("./client", () => ({
  pageToken: () => "token",
  streamAddress: (path: string) => path,
  tokenHeaders: () => ({}),
}));

function socket(index: number): FakeSocket {
  const made = FakeSocket.made[index];
  if (!made) throw new Error(`No socket ${index} was opened.`);
  return made;
}

/** A WebSocket the test drives: it opens at once, and says what the test makes it say. */
class FakeSocket {
  static made: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: string[] = [];
  closed = false;

  constructor(public url: string) {
    FakeSocket.made.push(this);
    queueMicrotask(() => this.onopen?.());
  }

  send(text: string) {
    this.sent.push(text);
  }

  close() {
    this.closed = true;
  }

  say(kind: string, number?: number, data: unknown = {}) {
    this.onmessage?.({ data: JSON.stringify({ kind, number, data }) });
  }
}

describe("following a job over its socket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.made = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("window", { location: { href: "http://127.0.0.1:8000/" } });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("opens another socket from the last event when one goes silent, and keeps it while heartbeats come", async () => {
    const steps: unknown[] = [];
    followJobEvents("job1", { step: (data) => steps.push(data) });
    await vi.advanceTimersByTimeAsync(0);
    const first = socket(0);
    first.say("step", 4, { kind: "tool" });

    await vi.advanceTimersByTimeAsync(SILENT_MS - 1);
    first.say("heartbeat");
    await vi.advanceTimersByTimeAsync(SILENT_MS - 1);
    expect(FakeSocket.made).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(first.closed).toBe(true);
    expect(FakeSocket.made).toHaveLength(2);
    expect(socket(1).url).toContain("after=4");
    socket(1).say("step", 5, { kind: "tool_done" });
    expect(steps).toEqual([{ kind: "tool" }, { kind: "tool_done" }]);
  });

  it("stops watching once the job is done", async () => {
    followJobEvents("job1", {});
    await vi.advanceTimersByTimeAsync(0);
    socket(0).say("done", 2, { state: "done" });
    await vi.advanceTimersByTimeAsync(SILENT_MS * 3);
    expect(FakeSocket.made).toHaveLength(1);
  });
});
