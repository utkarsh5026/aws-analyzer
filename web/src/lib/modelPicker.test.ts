import { describe, expect, it } from "vitest";
import type { AgentModels, PickerModel } from "../api/agent";
import type { ModelRoute } from "../api/models";
import {
  anywhereNote,
  flatLines,
  isBeyond,
  leftOut,
  looksLikeAnId,
  modelTitle,
  pickerGroups,
  reachChoices,
  routeWithin,
  SUGGESTED_TITLE,
  startingReach,
  YOURS_TITLE,
} from "./modelPicker";

const SONNET = "anthropic.claude-sonnet-4-5-20250929-v1:0";
const TEAM = "arn:aws:bedrock:ap-south-1:123456789012:application-inference-profile/k3x9agent";

function route(over: Partial<ModelRoute>): ModelRoute {
  return {
    invoke_id: "",
    kind: "cross-region",
    label: "Asia Pacific",
    sends_to: "ap-south-1, ap-southeast-1",
    price_in: 3.3,
    price_out: 16.5,
    is_default: false,
    in_use: false,
    ...over,
  };
}

function model(over: Partial<PickerModel>): PickerModel {
  return { id: "", name: "", status: "ACTIVE", in_use: false, calls_tools: true, routes: [], ...over };
}

const sonnet = model({
  id: SONNET,
  name: "Claude Sonnet 4.5",
  routes: [
    route({ invoke_id: `apac.${SONNET}`, is_default: true }),
    route({ invoke_id: `global.${SONNET}`, label: "Global", sends_to: "any region", price_in: 3, price_out: 15 }),
    route({ invoke_id: TEAM, kind: "yours", label: "agent-sonnet-team" }),
  ],
});
const llama = model({
  id: "meta.llama3-70b-instruct-v1:0",
  name: "Llama 3 70B Instruct",
  calls_tools: false,
  routes: [
    route({
      invoke_id: "meta.llama3-70b-instruct-v1:0",
      kind: "on demand",
      label: "This region",
      sends_to: "ap-south-1",
      is_default: true,
    }),
  ],
});
const nova = model({
  id: "amazon.nova-pro-v1:0",
  name: "Nova Pro",
  routes: [
    route({
      invoke_id: "amazon.nova-pro-v1:0",
      kind: "on demand",
      label: "This region",
      sends_to: "ap-south-1",
      is_default: true,
    }),
  ],
});
const DATA: AgentModels = {
  region: "ap-south-1",
  read_at: "2026-12-05T10:00:00+00:00",
  in_use: "",
  picks: [
    { kind: "balanced", title: "Balanced", why: "", model_id: SONNET },
    { kind: "fast", title: "Fast and cheap", why: "", model_id: "meta.llama3-70b-instruct-v1:0" },
  ],
  providers: [
    { provider: "Anthropic", models: [sonnet] },
    { provider: "Amazon", models: [nova] },
    { provider: "Meta", models: [llama] },
  ],
  problems: [],
};

describe("pickerGroups", () => {
  it("lists the suggested first, then your profiles, then each company's others, each model once", () => {
    const groups = pickerGroups(DATA, "", "geography");
    expect(groups.map((group) => group.title)).toEqual([SUGGESTED_TITLE, YOURS_TITLE, "Amazon"]);
    expect(groups[0]?.lines.map((line) => [line.name, line.note])).toEqual([["Claude Sonnet 4.5", "Balanced"]]);
    expect(groups[1]?.lines.map((line) => [line.name, line.note, line.sends])).toEqual([
      ["agent-sonnet-team", "Calls Claude Sonnet 4.5", TEAM],
    ]);
  });

  it("leaves out the models that can't call tools, until they're searched for", () => {
    expect(leftOut(DATA)).toBe(1);
    const [line] = flatLines(pickerGroups(DATA, "llama", "geography"));
    expect([line?.sends, line?.note]).toEqual(["", "Can't call tools, which the agent needs"]);
  });

  it("finds a profile by the model it points to, and a model by an ID it's called with", () => {
    expect(flatLines(pickerGroups(DATA, "team", "geography")).map((line) => line.kind)).toEqual(["profile"]);
    expect(flatLines(pickerGroups(DATA, "global.anthropic", "geography")).map((line) => line.kind)).toEqual(["model"]);
  });

  it("offers an ID or ARN nothing matches as typed", () => {
    const [group] = pickerGroups(DATA, "us.amazon.nova-premier-v1:0", "geography");
    expect(group?.lines[0]?.sends).toBe("us.amazon.nova-premier-v1:0");
    expect(pickerGroups(DATA, "gpt five", "geography")).toEqual([]);
    expect(looksLikeAnId(TEAM) && !looksLikeAnId("sonnet")).toBe(true);
  });
});

describe("how far requests may travel", () => {
  it("offers what the region's models do, and starts with the way the one in use goes", () => {
    expect(reachChoices(DATA).map((choice) => choice.title)).toEqual([
      "Only ap-south-1",
      "Asia Pacific regions",
      "Anywhere",
    ]);
    expect(startingReach(DATA)).toBe("geography");
    expect(startingReach({ ...DATA, in_use: `global.${SONNET}` })).toBe("global");
  });

  it("calls each model the way that keeps within it", () => {
    expect(routeWithin(sonnet, "geography")?.invoke_id).toBe(`apac.${SONNET}`);
    expect(routeWithin(sonnet, "global")?.invoke_id).toBe(`global.${SONNET}`);
    expect(routeWithin(nova, "global")?.sends_to).toBe("ap-south-1");
  });

  it("warns on a model that can't be kept as near as asked", () => {
    const nearest = routeWithin(sonnet, "region");
    expect(nearest && isBeyond(nearest, "region")).toBe(true);
    const [line] = flatLines(pickerGroups(DATA, "", "region"));
    expect([line?.note, line?.isWarning]).toEqual(["Goes to Asia Pacific regions", true]);
  });

  it("weighs going anywhere against leaving the geography", () => {
    expect(anywhereNote(DATA)).toBe(
      "Anywhere is about 9% cheaper, but what the agent reads may leave Asia Pacific regions.",
    );
    expect(anywhereNote({ ...DATA, picks: [] })).toBe("");
  });
});

describe("modelTitle", () => {
  it("names a Bedrock family in words, a profile by its last part and any other model as given", () => {
    expect(modelTitle("bedrock", "claude-haiku-4-5")).toBe("Claude Haiku 4.5");
    expect(modelTitle("bedrock", "claude-opus-5")).toBe("Claude Opus 5");
    expect(modelTitle("bedrock", TEAM)).toBe("k3x9agent");
    expect(modelTitle("openai", "gpt-4.1-mini")).toBe("gpt-4.1-mini");
  });
});
