import { describe, expect, it } from "vitest";
import type { PageRun, PerformancePage } from "../api/performance";
import {
  changeWords,
  cpuSlowdown,
  memoryChoices,
  memoryLabel,
  memoryWhatIf,
  newestTimeout,
  percentile,
  runsBetween,
  startingMemory,
  stretchStats,
  typicalChange,
} from "./performance";

function run(minute: number, overrides: Partial<PageRun> = {}): PageRun {
  return {
    request_id: `r${minute}`,
    time: `2026-11-29T10:${String(minute).padStart(2, "0")}:00Z`,
    duration_ms: 1000,
    billed_ms: 1000,
    memory_mb: 1024,
    used_mb: 180,
    cold: false,
    init_ms: null,
    status: "ok",
    version: "$LATEST",
    ...overrides,
  };
}

const runs = [
  run(1),
  run(2, { duration_ms: 3000, billed_ms: 3000, cold: true, init_ms: 900 }),
  run(3, { duration_ms: 60000, billed_ms: 60000, status: "timeout" }),
  run(4, { duration_ms: 2000, billed_ms: 2000, used_mb: 300 }),
];

const basis = {
  gb_second: 0.0000166667,
  request_million: 0.2,
  month_factor: 30.4,
  memory_steps: [128, 256, 512, 1024, 2048],
  least_mb: 128,
  most_mb: 10240,
  memory_per_vcpu: 1769,
  cli: "--function-name orders-etl --region us-east-1",
  prices: "us-east-1 list prices",
};

function page(overrides: Partial<PerformancePage> = {}): PerformancePage {
  return {
    function: { name: "orders-etl", memory: 1024, timeout: 60, architecture: "x86_64" },
    since: "2026-11-29T00:00:00Z",
    until: "2026-11-30T00:00:00Z",
    window: "24 hours",
    window_days: 1,
    timeout_s: 60,
    verdict: null,
    stats: {} as PerformancePage["stats"],
    before: null,
    runs,
    bins: [],
    cold_warm: null,
    containers: [],
    memory_mb: 1024,
    memory_peak_mb: 300,
    memory_to_try: 512,
    findings: [],
    passing: [],
    basis,
    truncated: false,
    covered_from: null,
    errors: {},
    ...overrides,
  };
}

describe("the Performance tab's numbers", () => {
  it("uses the server's nearest-rank percentile", () => {
    expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4], 90)).toBe(4);
    expect(percentile([], 50)).toBeNull();
  });

  it("narrows to a stretch dragged across, either way", () => {
    const from = Date.parse("2026-11-29T10:02:00Z");
    const to = Date.parse("2026-11-29T10:03:30Z");
    expect(runsBetween(runs, to, from).map((each) => each.request_id)).toEqual(["r2", "r3"]);
    expect(stretchStats(runs)).toMatchObject({ runs: 4, timeouts: 1, cold: 1, medianMs: 2000, longestMs: 3000 });
  });
});

describe("the memory what-if", () => {
  it("offers Lambda's sizes with the one it has, and starts on the one worth trying", () => {
    expect(memoryChoices(basis, 1000)).toEqual([128, 256, 512, 1000, 1024, 2048]);
    expect(startingMemory(page())).toBe(512);
    expect(startingMemory(page({ memory_to_try: null }))).toBe(1024);
  });

  it("slows a computing run in proportion to the CPU, up to one vCPU", () => {
    expect(cpuSlowdown(1024, 512, basis)).toBe(2);
    expect(cpuSlowdown(1024, 2048, basis)).toBe(1);
    expect(cpuSlowdown(3008, 2048, basis)).toBeCloseTo(1769 / 1769);
  });

  it("works out the cost a month at both ends, and whether runs fit", () => {
    const half = memoryWhatIf(page(), 512);
    expect(half.computeSameSpeed).toBeCloseTo(half.computeNow / 2, 6);
    expect(half.computeSlower).toBeCloseTo(half.computeNow, 6);
    expect(half.slowdown).toBe(2);
    expect(half.typicalMs).toBe(2000);
    expect(half.fit).toBe("fits");
    expect(half.command).toBe(
      "aws lambda update-function-configuration --function-name orders-etl --region us-east-1 --memory-size 512",
    );
    const tight = memoryWhatIf(page(), 256);
    expect(tight.fit).toBe("killed");
    expect(tight.runsKilled).toBe(1);
    expect(memoryWhatIf(page({ memory_peak_mb: 200 }), 256).fit).toBe("tight");
    expect(memoryWhatIf(page(), 128).nearTimeout).toBe(false);
    expect(memoryWhatIf(page({ timeout_s: 5 }), 256).nearTimeout).toBe(true);
  });

  it("starts from the month CloudWatch measured when there is one", () => {
    const half = memoryWhatIf(page(), 512, 2.4);
    expect(half.computeNow).toBe(2.4);
    expect(half.computeSameSpeed).toBeCloseTo(1.2, 6);
    expect(half.computeSlower).toBeCloseTo(2.4, 6);
  });

  it("says a change in words", () => {
    expect(changeWords(50, 100)).toBe("−50%");
    expect(changeWords(112, 100)).toBe("+12%");
    expect(changeWords(100, 100)).toBe("the same");
  });
});

describe("the Performance tab's strip", () => {
  it("says how the typical run changed, or nothing without a before", () => {
    expect(typicalChange(4810, 3760)).toBeCloseTo(0.279, 3);
    expect(typicalChange(4810, null)).toBeNull();
    expect(typicalChange(null, 3760)).toBeNull();
  });

  it("finds the newest run that hit the timeout", () => {
    const run = (request_id: string, time: string, status: string) => ({ request_id, time, status }) as PageRun;
    const runs = [
      run("a", "2026-12-05T01:00:00Z", "timeout"),
      run("b", "2026-12-05T03:00:00Z", "timeout"),
      run("c", "2026-12-05T04:00:00Z", "ok"),
    ];
    expect(newestTimeout(runs)?.request_id).toBe("b");
    expect(newestTimeout([runs[2] as PageRun])).toBeNull();
  });
});

describe("the what-if chart", () => {
  it("labels memory in MB below a GB and in GB from one", () => {
    expect(memoryLabel(512)).toBe("512");
    expect(memoryLabel(1024)).toBe("1 GB");
    expect(memoryLabel(1536)).toBe("1.5 GB");
  });
});
