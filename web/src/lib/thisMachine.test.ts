import { describe, expect, it } from "vitest";
import type { LiveProcess, MachineDisk, MachinePoint } from "../api/sagemaker";
import {
  biggestBurst,
  burstWords,
  costNow,
  cpuWords,
  freeAfterClearing,
  hostVerdictLinks,
  partColours,
  processState,
  spanWords,
  stateWords,
  uptimeWords,
  withPoint,
} from "./thisMachine";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const GB = 1024 ** 3;

function kernel(changes: Partial<LiveProcess>): LiveProcess {
  return {
    pid: 1,
    name: "churn-eda.ipynb",
    command: "python -m ipykernel_launcher",
    kind: "notebook kernel · py310",
    memory: 1.2 * GB,
    cpu: 0.6,
    notebook: "notebooks/churn-eda.ipynb",
    kernel_name: "py310",
    is_kernel: true,
    is_this_server: false,
    state: "idle",
    busy_since: null,
    last_activity: null,
    forgotten: false,
    ...changes,
  };
}

function point(seconds: number, cpu: number, busiest = ""): MachinePoint {
  return { at: new Date(NOW + seconds * 1000).toISOString(), cpu, memory: 0.4, gpu: 0, busiest };
}

const DISK: MachineDisk = {
  path: "/home/sagemaker-user",
  label: "space volume",
  note: "",
  total: 50 * GB,
  used: 44 * GB,
  free: 6 * GB,
  parts: [
    { name: "data/", size: 20 * GB, kind: "folder" },
    { name: "Jupyter trash", size: 4 * GB, kind: "clearable" },
    { name: "models/", size: 3 * GB, kind: "folder" },
    { name: "elsewhere on the disk", size: 17 * GB, kind: "elsewhere" },
    { name: "free", size: 6 * GB, kind: "free" },
  ],
  clearable: [{ what: "Jupyter trash", size: 4 * GB, why: "", command: "rm -rf ~/.local/share/Trash/*" }],
  truncated: false,
};

describe("thisMachine", () => {
  it("gives the verdict a button per problem, the first filled", () => {
    expect(hostVerdictLinks(["disk", "gpu", "idle"], DISK)).toEqual([
      { label: "Free 4.0 GB", href: "#/sagemaker_env/machine?focus=disk", isPrimary: true },
      { label: "See the cheaper instance", href: "#/sagemaker_env/machine?focus=fixes", isPrimary: false },
    ]);
    expect(hostVerdictLinks(["gpu", "idle"], null)).toHaveLength(1);
    expect(hostVerdictLinks([], DISK)).toEqual([]);
  });

  it("says spans of time in words", () => {
    expect(spanWords(42)).toBe("42 s");
    expect(spanWords(400)).toBe("7 min");
    expect(spanWords(11520)).toBe("3 h 12 min");
    expect(spanWords(190000)).toBe("2 d 4 h");
    expect(uptimeWords("2026-12-10T06:46:00Z", NOW)).toBe("2 d 5 h 14 min");
    expect(uptimeWords(null, NOW)).toBe("");
  });

  it("says what each kernel is doing", () => {
    const busy = kernel({ state: "busy", busy_since: "2026-12-12T11:59:18Z" });
    expect(stateWords(busy, NOW)).toBe("running a cell for 42 s");
    expect(processState(busy)).toBe("busy");
    const idle = kernel({ last_activity: "2026-12-12T11:54:00Z" });
    expect(stateWords(idle, NOW)).toBe("idle 6 min");
    const stale = kernel({ last_activity: "2026-12-12T08:48:00Z", forgotten: true });
    expect(stateWords(stale, NOW)).toBe("idle 3 h 12 min, holds 1.2 GB");
    expect(processState(stale)).toBe("stale");
    expect(stateWords(kernel({ is_kernel: false, is_this_server: true }), NOW)).toBe("serves this page");
    expect(processState(kernel({ is_kernel: false }))).toBe("");
  });

  it("writes a vCPU share as top does", () => {
    expect(cpuWords(0.61)).toBe("61%");
    expect(cpuWords(0.004)).toBe("0.4%");
    expect(cpuWords(0)).toBe("0%");
    expect(cpuWords(null)).toBe("—");
  });

  it("adds each point once and keeps the last ten minutes", () => {
    const history = [point(-700, 0.1), point(-5, 0.1)];
    const added = withPoint(history, point(0, 0.2), 600);
    expect(added.map((each) => each.cpu)).toEqual([0.1, 0.2]);
    expect(withPoint(added, point(0, 0.2), 600)).toBe(added);
    expect(withPoint(added, null, 600)).toBe(added);
  });

  it("names the busiest burst of work", () => {
    const points = [
      point(0, 0.05),
      point(5, 0.3, "notebooks/churn-eda.ipynb"),
      point(10, 0.4, "notebooks/churn-eda.ipynb"),
      point(15, 0.2, "notebooks/churn-eda.ipynb"),
      point(20, 0.05),
      point(25, 0.5, "x.ipynb"),
    ];
    const burst = biggestBurst(points);
    expect(burst).toMatchObject({ start: 1, end: 3, peak: 2, seconds: 10 });
    expect(burstWords(burst as NonNullable<typeof burst>)).toBe("churn-eda.ipynb ran a cell · 10 s");
    expect(biggestBurst([point(0, 0.05)])).toBeNull();
  });

  it("ticks the cost on at its hourly price", () => {
    const cost = {
      hourly: 1.8,
      since_start: 80,
      running_seconds: 1,
      rough: false,
      month_if_on: null,
      storage_month: null,
      idle: "off",
      idle_minutes: null,
      idle_source: "",
    };
    expect(costNow(cost, "2026-12-12T11:00:00Z", NOW)).toBeCloseTo(81.8);
    expect(costNow({ ...cost, since_start: null }, "2026-12-12T11:00:00Z", NOW)).toBeNull();
  });

  it("colours the disk's parts and says what clearing frees", () => {
    expect(partColours(DISK.parts)).toEqual([
      "var(--accent)",
      "var(--warn)",
      "color-mix(in srgb, var(--accent) 60%, var(--surface))",
      "color-mix(in srgb, var(--ink) 28%, transparent)",
      "transparent",
    ]);
    expect(freeAfterClearing(DISK)).toBeCloseTo(0.2);
  });
});
