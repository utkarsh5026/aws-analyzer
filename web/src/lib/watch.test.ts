import { describe, expect, it } from "vitest";
import type { Tile, TileWait, Wall, WatchEvent, WatchState } from "../api/watch";
import { parseRoute } from "./route";
import {
  amountWords,
  beganWords,
  clockTicks,
  costWords,
  countedWords,
  followedGroups,
  headline,
  homeLine,
  isWaiting,
  minuteOf,
  momentOf,
  newsSince,
  noticeWords,
  orderedTiles,
  pendingWait,
  thingOf,
  tileOf,
  waitWords,
  writtenAddress,
} from "./watch";

const KINDS = [
  {
    kind: "function",
    service: "lambda_functions",
    title: "Lambda function",
    pages: ["lambda_functions/@function"],
    waits: [],
  },
  {
    kind: "queue",
    service: "messaging",
    title: "SQS queue",
    pages: ["messaging/@queue", "messaging/queue_info"],
    waits: [],
  },
];

function tile(shown: string, state: WatchState, more: Partial<Tile> = {}): Tile {
  return {
    id: `function|${shown}`,
    kind: "function",
    name: shown,
    shown,
    service: "lambda_functions",
    title: "Lambda function",
    region: "us-east-1",
    href: "",
    reading: { state, says: "", more: "", chart: null, links: [] },
    since: null,
    read_at: null,
    began: null,
    began_earlier: false,
    numbers: [],
    marks: [],
    log_groups: [],
    waits: [],
    ...more,
  };
}

function wall(...tiles: Tile[]): Wall {
  return {
    tiles,
    events: [],
    kinds: KINDS,
    most: 30,
    cost: 0.144,
    cost_hours: 8,
    read_at: null,
    problem: "",
    clock: null,
    story: { lead: "", rest: "" },
    sets: [],
    unsaved: [],
  };
}

describe("headline", () => {
  it("names what needs attention, or counts it", () => {
    expect(headline(wall(tile("etl", "bad"), tile("api", "ok")))).toBe("etl needs attention");
    expect(headline(wall(tile("etl", "bad"), tile("api", "bad")))).toBe("etl and api need attention");
    const three = [tile("a", "bad"), tile("b", "bad"), tile("c", "bad"), tile("d", "ok")];
    expect(headline(wall(...three))).toBe("3 of 4 need attention");
  });

  it("says when all is fine, being read, unread or worth a look", () => {
    expect(headline(wall())).toBe("Nothing watched yet");
    expect(headline(wall(tile("a", "ok"), tile("b", "quiet")))).toBe("All 2 are fine");
    expect(headline(wall(tile("a", "ok")))).toBe("a is fine");
    expect(headline(wall(tile("a", "reading")))).toBe("Reading 1 thing…");
    expect(headline(wall(tile("a", "warn"), tile("b", "ok")))).toBe("Nothing failing, 1 worth a look");
    expect(headline(wall(tile("a", "unread"), tile("b", "ok")))).toBe("Couldn't read 1 thing");
  });
});

describe("homeLine", () => {
  it("counts what's watched and what needs attention", () => {
    expect(homeLine(null)).toBe("");
    expect(homeLine(wall())).toBe("");
    expect(homeLine(wall(tile("a", "bad"), tile("b", "ok")))).toBe("Watching 2: 1 needs attention");
    expect(homeLine(wall(tile("a", "ok"), tile("b", "quiet")))).toBe("Watching 2: all fine");
    expect(homeLine(wall(tile("a", "warn")))).toBe("Watching 1");
  });
});

describe("orderedTiles", () => {
  it("puts what needs attention first and keeps the rest in order", () => {
    const tiles = [tile("a", "ok"), tile("b", "warn"), tile("c", "bad")];
    expect(orderedTiles(tiles).map((each) => each.shown)).toEqual(["c", "a", "b"]);
  });
});

describe("thingOf", () => {
  it("knows the thing an address shows from the kinds' own pages", () => {
    expect(thingOf(parseRoute("#/lambda_functions/@function/etl?tab=logs"), KINDS)).toEqual({
      kind: "function",
      name: "etl",
    });
    expect(thingOf(parseRoute("#/messaging/@queue/orders"), KINDS)).toEqual({ kind: "queue", name: "orders" });
    expect(thingOf(parseRoute("#/messaging/queue_info?name=orders&run=1"), KINDS)).toEqual({
      kind: "queue",
      name: "orders",
    });
    expect(thingOf(parseRoute("#/messaging/queue_info"), KINDS)).toBeNull();
    expect(thingOf(parseRoute("#/s3/@bucket/acme"), KINDS)).toBeNull();
  });
});

describe("tileOf", () => {
  it("finds a thing by its name or its ARN, in the right region", () => {
    const now = wall(tile("etl", "ok"));
    const arn = "arn:aws:lambda:us-east-1:123456789012:function:etl";
    expect(tileOf(now, { kind: "function", name: "etl" }, "us-east-1")?.shown).toBe("etl");
    expect(tileOf(now, { kind: "function", name: arn }, "eu-west-1")?.shown).toBe("etl");
    expect(tileOf(now, { kind: "function", name: arn.replace("us-east-1", "eu-west-1") }, "")).toBeUndefined();
    expect(tileOf(now, { kind: "queue", name: "etl" }, "us-east-1")).toBeUndefined();
    const byArn = wall(tile("etl", "ok", { name: arn }));
    expect(tileOf(byArn, { kind: "function", name: "etl" }, "us-east-1")?.shown).toBe("etl");
  });
});

function event(what: WatchEvent["what"], id: string, minute: number): WatchEvent {
  const at = `2026-12-22T10:0${minute}:00Z`;
  return { what, tile_id: id, shown: id, service: "", says: "", more: "", at, wait: "", is_bad: false };
}

describe("newsSince", () => {
  it("tells each thing's newest event once", () => {
    const events = [event("started", "a", 1), event("started", "b", 2), event("recovered", "a", 3)];
    expect(newsSince(events, "").map((each) => [each.tile_id, each.what])).toEqual([
      ["b", "started"],
      ["a", "recovered"],
    ]);
    expect(newsSince(events, "2026-12-22T10:02:00Z").map((each) => each.tile_id)).toEqual(["a"]);
    expect(newsSince(events, "2026-12-22T10:03:00Z")).toEqual([]);
  });
});

describe("words", () => {
  it("says what watching costs", () => {
    expect(costWords(wall())).toBe("about $0.14 for 8 hours");
    expect(costWords({ ...wall(), cost: 0.004 })).toBe("under $0.01 for 8 hours");
  });

  it("says when trouble began, and by when at the latest", () => {
    const began = "2026-10-02T14:22:00Z";
    expect(beganWords(tile("a", "bad", { began }))).toContain("22");
    expect(beganWords(tile("a", "bad"))).toBe("");
    expect(beganWords(tile("a", "bad", { began, began_earlier: true }))).not.toBe(
      beganWords(tile("a", "bad", { began })),
    );
  });

  it("names what a chart counts without its colours", () => {
    const chart = { shape: "bars" as const, values: [], label: "calls a minute, failed in red", bad: [] };
    expect(countedWords(chart)).toBe("calls a minute");
  });
});

describe("the wall's clock", () => {
  const CLOCK = "2026-10-02T13:31:00Z";

  it("goes from a minute's place to its moment and back", () => {
    const moment = momentOf(CLOCK, 53);
    expect(Date.parse(moment)).toBe(Date.parse("2026-10-02T14:24:00Z"));
    expect(minuteOf(CLOCK, moment)).toBe(53);
    expect(minuteOf(CLOCK, "2026-10-02T14:24:59Z")).toBe(53);
    expect(minuteOf(CLOCK, "2026-10-02T13:30:00Z")).toBeNull();
    expect(minuteOf(CLOCK, "2026-10-02T14:31:00Z")).toBeNull();
  });

  it("marks the quarters of an hour", () => {
    expect(clockTicks(CLOCK).map((tick) => tick.minute)).toEqual([14, 29, 44, 59]);
  });
});

describe("the watched log groups", () => {
  it("follows each group once, up to what live takes, and says how many it left", () => {
    const names = Array.from({ length: 12 }, (_, place) => `/aws/lambda/f${place}`);
    const tiles = [tile("a", "bad", { log_groups: names.slice(0, 7) }), tile("b", "ok", { log_groups: names })];
    expect(followedGroups(tiles)).toEqual({ groups: names.slice(0, 10), left: 2 });
  });

  it("asks for the last hour, or the picked minute alone", () => {
    const wanted = { groups: ["/aws/lambda/a"], errorsOnly: false, minute: null };
    expect(writtenAddress(wanted)).toContain("since=1h");
    const minute = writtenAddress({ ...wanted, errorsOnly: true, minute: "2026-10-02T14:24:00.000Z" });
    expect(minute).toContain("errors=true");
    expect(minute).toMatch(/since=.*14%3A24.*until=.*14%3A2[45]/);
  });
});

describe("tell me when", () => {
  const wait: TileWait = {
    id: "empty|",
    key: "empty",
    about: "",
    label: "it's empty",
    asked: "2026-12-22T10:00:00Z",
    says: "3 messages left",
    is_bad: false,
    done_at: null,
  };
  const over = { ...wait, says: "The queue is empty", done_at: new Date().toISOString() };

  it("says what's waited for and how far it is, then how it ended", () => {
    expect(waitWords(wait)).toEqual({ lead: "Telling you when it's empty", more: "3 messages left" });
    expect(waitWords(over).lead).toBe("The queue is empty");
    expect(waitWords(over).more).toMatch(/^at \d\d:\d\d$/);
  });

  it("knows what's still waited for", () => {
    const on = tile("orders", "ok", { waits: [wait] });
    expect(pendingWait(on, "empty")).toBe(wait);
    expect(pendingWait(on, "empty", "arn:one")).toBeUndefined();
    expect(pendingWait(tile("orders", "ok", { waits: [over] }), "empty")).toBeUndefined();
    expect(isWaiting(wall(on))).toBe(true);
    expect(isWaiting(wall(tile("orders", "ok", { waits: [over] })))).toBe(false);
  });

  it("tells it beside the same thing's failure, in words of its own", () => {
    const failing = event("started", "a", 1);
    const told = { ...event("told", "a", 2), wait: "empty|", says: "The queue is empty", more: "You asked" };
    expect(newsSince([told, failing], "")).toHaveLength(2);
    expect(noticeWords(told)).toEqual({ title: `${told.shown}: The queue is empty`, more: "You asked", isBad: false });
    expect(noticeWords({ ...told, is_bad: true }).isBad).toBe(true);
    expect(noticeWords(failing).isBad).toBe(true);
    expect(noticeWords(event("recovered", "a", 3)).title).toContain("is back to normal");
  });
});

describe("amountWords", () => {
  it("writes a share with its sign right after it and other units apart", () => {
    expect([amountWords(61.4, "%"), amountWords(4200, "ms"), amountWords(7, "")]).toEqual(["61%", "4.2 s", "7"]);
  });
});
