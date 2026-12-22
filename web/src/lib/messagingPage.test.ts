import { describe, expect, it } from "vitest";
import type { MapBox, MessagingPage } from "../api/messaging";
import {
  boxRoute,
  daysOf,
  durationWords,
  lifeUsed,
  MESSAGING_TABS,
  messagingPage,
  messagingPageForAction,
  messagingTabOf,
  messagingVerdictLinks,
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
    tables: {} as MessagingPage["tables"],
  };
}

describe("tabs and addresses", () => {
  it("opens the Overview for a tab there isn't", () => {
    expect(messagingTabOf("dead_letters").label).toBe("Dead letters");
    expect(messagingTabOf("nope").key).toBe("overview");
  });

  it("keeps the default days out of the address", () => {
    expect(messagingPage()).toBe("#/messaging/overview");
    expect(messagingPage("queues", 30)).toBe("#/messaging/queues?days=30");
  });

  it("reads days forgivingly", () => {
    expect(daysOf({ days: "30" })).toBe(30);
    expect(daysOf({ days: "0" })).toBe(7);
    expect(daysOf({ days: "abc" })).toBe(7);
    expect(daysOf({})).toBe(7);
  });

  it("counts what each tab holds", () => {
    const counts = MESSAGING_TABS.map((tab) => tabCount(page({ dead: 42 }), tab));
    expect(counts).toEqual([null, 9, 3, 4, 42]);
  });
});

describe("where calls and boxes go", () => {
  it("sends dead_letters() to its tab and leaves the rest", () => {
    expect(messagingPageForAction({ call: "dead_letters()", command: "dead_letters" })).toBe(
      "#/messaging/dead_letters",
    );
    expect(messagingPageForAction({ call: "follow('x')", command: "follow" })).toBeNull();
    expect(messagingPageForAction({ call: "aws sqs ...", cli: true })).toBeNull();
  });

  it("opens a box's report, or nothing for an endpoint", () => {
    const queue = box({ opens: { service: "messaging", command: "queue_info", args: { name: "orders" } } });
    expect(boxRoute(queue)).toBe("#/messaging/queue_info?name=orders&run=1");
    expect(boxRoute(box({ kind: "HTTPS" }))).toBeNull();
  });
});

describe("the verdict's buttons", () => {
  it("puts dead letters first, then follows the failing topic", () => {
    const failing = box({ kind: "SNS topic", name: "orders-events", tone: "bad" });
    const links = messagingVerdictLinks(page({ dead: 42, boxes: [failing] }));
    expect(links.map((link) => [link.label, link.isPrimary])).toEqual([
      ["Open dead letters", true],
      ["Follow orders-events", false],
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
