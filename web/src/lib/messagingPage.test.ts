import { describe, expect, it } from "vitest";
import type { ListedQueue, MapBox, MessagingPage } from "../api/messaging";
import {
  boxRoute,
  chipCounts,
  daysOf,
  durationWords,
  keptLines,
  lifeUsed,
  MESSAGING_TABS,
  messagingPage,
  messagingPlaceOfCall,
  messagingPlaceOfCommand,
  messagingTabOf,
  messagingVerdictLinks,
  namesWords,
  QUEUE_CHIPS,
  tabCount,
} from "./messagingPage";

function box(more: Partial<MapBox>): MapBox {
  return {
    key: "k",
    column: 0,
    row: 0,
    kind: "Queue",
    name: "orders",
    detail: "",
    tone: "",
    opens: {},
    stuck: 0,
    is_here: false,
    ...more,
  };
}

function page(more: { dead?: number; unread?: number; boxes?: MapBox[] } = {}): MessagingPage {
  return {
    region: "us-east-1",
    days: 7,
    read_at: "2026-12-06T10:00:00Z",
    verdict: { headline: "", detail: "", tone: "" },
    numbers: {
      queues: 9,
      topics: 3,
      rules: 4,
      arrived: 0,
      daily: [],
      failed: 0,
      attempted: 0,
      dead: more.dead ?? 0,
      dead_left_s: null,
      unread: more.unread ?? 0,
      unread_queue: "",
    },
    map: { boxes: more.boxes ?? [], wires: [], left_out: 0 },
    findings: [],
    passing: [],
    let_in: [],
    dead_letters: [],
    waiting: [],
    cost: [],
    monthly: null,
    notes: [],
    errors: {},
    lists: { queues: [], topics: [], rules: [], verdicts: {} },
  };
}

describe("tabs and addresses", () => {
  it("opens the Overview for a tab there isn't", () => {
    expect(messagingTabOf("dead_letters").label).toBe("Dead letters");
    expect(messagingTabOf("nope").key).toBe("overview");
  });

  it("keeps the default days out of the address", () => {
    expect(messagingPage()).toBe("#/messaging/overview");
    expect(messagingPage("queues", { days: 30 })).toBe("#/messaging/queues?since=30d");
  });

  it("reads days forgivingly", () => {
    expect(daysOf({ days: "30" })).toEqual({ days: 30 });
    expect(daysOf({ days: "0" })).toEqual({ days: 7 });
    expect(daysOf({ days: "abc" })).toEqual({ days: 7 });
    expect(daysOf({})).toEqual({ days: 7 });
  });

  it("counts what each tab holds", () => {
    const counts = MESSAGING_TABS.map((tab) => tabCount(page({ dead: 42 }), tab));
    expect(counts).toEqual([null, 9, 3, 4, 42]);
  });
});

describe("where calls and boxes go", () => {
  it("sends every command's call to the place that took its report's", () => {
    const place = (command: string, args: unknown[] = [], kwargs = {}) =>
      messagingPlaceOfCall({ call: command, command, args, kwargs });
    expect(place("dead_letters")).toBe("#/messaging/dead_letters");
    expect(place("overview", [], { days: 30 })).toBe("#/messaging/overview?since=30d");
    expect(place("queue_info", ["orders"])).toBe("#/messaging/@queue/orders");
    expect(place("rule_info", ["order-placed"], { bus: "shop" })).toBe("#/messaging/@rule/shop%2Forder-placed");
    expect(place("rule_info", ["nightly"], { bus: "default" })).toBe("#/messaging/@rule/nightly");
    expect(place("follow", ["orders-events"])).toBe("#/messaging/@any/orders-events");
    expect(messagingPlaceOfCall({ call: "aws sqs ...", cli: true })).toBeNull();
    expect(place("errors", ["orders-etl"])).toBeNull();
  });

  it("sends an old report's address with no name to its list", () => {
    expect(messagingPlaceOfCommand("topic_info", {})).toBe("#/messaging/topics");
    expect(messagingPlaceOfCommand("follow", {})).toBe("#/messaging/overview");
    expect(messagingPlaceOfCommand("queue_info", { name: "orders", run: "1" })).toBe("#/messaging/@queue/orders");
  });

  it("opens a box's page, or nothing for an endpoint", () => {
    const queue = box({ opens: { service: "messaging", command: "queue_info", args: { name: "orders" } } });
    expect(boxRoute(queue)).toBe("#/messaging/@queue/orders");
    expect(boxRoute(box({ kind: "HTTPS" }))).toBeNull();
  });
});

describe("the verdict's buttons", () => {
  it("puts dead letters first, then opens the failing topic", () => {
    const failing = box({ kind: "SNS topic", name: "orders-events", tone: "bad" });
    const links = messagingVerdictLinks(page({ dead: 42, boxes: [failing] }));
    expect(links.map((link) => [link.label, link.isPrimary])).toEqual([
      ["Open dead letters", true],
      ["Open orders-events", false],
    ]);
  });

  it("points at the queues when messages wait unread", () => {
    expect(messagingVerdictLinks(page({ unread: 5 }))).toEqual([
      { label: "Open queues", href: "#/messaging/queues", isPrimary: true },
    ]);
  });

  it("offers nothing when all is well", () => {
    expect(messagingVerdictLinks(page())).toEqual([]);
  });
});

describe("words and shares", () => {
  it("says durations as people do", () => {
    expect(durationWords(129_600)).toBe("1.5 days");
    expect(durationWords(5_400)).toBe("1.5 hours");
    expect(durationWords(86_400)).toBe("1 day");
    expect(durationWords(1_209_600)).toBe("14 days");
    expect(durationWords(30)).toBe("30 seconds");
  });

  it("measures how much of its life a message has used", () => {
    expect(lifeUsed(50, 100)).toBe(0.5);
    expect(lifeUsed(null, 100)).toBe(0);
    expect(lifeUsed(500, 100)).toBe(1);
  });
});

describe("the lists", () => {
  const queue = (more: Partial<ListedQueue>): ListedQueue => ({
    name: "orders",
    kind: "standard",
    status: "keeps up",
    tone: "ok",
    waiting: 0,
    in_flight: 0,
    oldest_s: null,
    kept_s: 345_600,
    sent: 10,
    handled: 10,
    daily: [],
    senders: [],
    readers: ["orders-etl"],
    dlq: "",
    monthly: 0,
    ...more,
  });
  const queues = [
    queue({
      name: "orders-dlq",
      kind: "dead letters",
      status: "holds failures",
      tone: "bad",
      waiting: 42,
      readers: [],
    }),
    queue({ name: "email-jobs", tone: "warn", waiting: 120, readers: [] }),
    queue({}),
  ];

  it("counts what each chip keeps", () => {
    expect(chipCounts(queues, QUEUE_CHIPS)).toEqual({ "": 3, look: 2, waiting: 2, unread: 1, dead: 1 });
  });

  it("keeps the lines that hold every word typed", () => {
    const names = (chip: string, text: string) =>
      keptLines(queues, chip, text, (each) => each.readers).map((each) => each.name);
    expect(names("", "orders")).toEqual(["orders-dlq", "orders"]);
    expect(names("", "keeps ETL")).toEqual(["orders"]);
    expect(names("dead", "email")).toEqual([]);
  });

  it("shortens a cell of names", () => {
    expect([[], ["a"], ["a", "b"], ["a", "b", "c", "d"]].map(namesWords)).toEqual(["", "a", "a, b", "a and 3 more"]);
  });
});
