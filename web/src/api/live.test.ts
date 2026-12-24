import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { followLive } from "./events";

vi.mock("./client", () => ({
  pageToken: () => "token",
  streamAddress: (path: string) => path,
  tokenHeaders: () => ({}),
}));

/** A WebSocket the test opens, talks through and drops. */
class FakeSocket {
  static made: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: string[] = [];

  constructor(public url: string) {
    FakeSocket.made.push(this);
    queueMicrotask(() => this.onopen?.());
  }

  send(text: string) {
    this.sent.push(text);
  }

  close() {}
}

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

it("asks for a live stream's address again when its connection drops, in the query and the first message", async () => {
  let since = "";
  followLive(() => `api/live/x/lines?name=etl${since}`, {
    sample: () => {
      since = "&since=10:00";
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  const first = FakeSocket.made[0];
  expect(first?.url).not.toContain("since");
  first?.onmessage?.({ data: JSON.stringify({ kind: "sample", number: 1, data: {} }) });
  first?.onclose?.();
  await vi.advanceTimersByTimeAsync(2_000);
  const second = FakeSocket.made[1];
  expect(second?.url).toContain("since=10:00");
  expect(JSON.parse(second?.sent[0] ?? "{}").params).toEqual({ name: "etl", since: "10:00" });
});
