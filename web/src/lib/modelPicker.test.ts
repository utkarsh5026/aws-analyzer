import { describe, expect, it } from "vitest";
import type { AgentModels, PickerModel } from "../api/agent";
import type { ModelRoute } from "../api/models";
import {
  ALL,
  companyChips,
  defaultRoute,
  findPicked,
  flatLines,
  globalTradeOff,
  isLinePicked,
  linePicked,
  looksLikeAnId,
  pickedId,
  pickerGroups,
  quickPickModels,
  routeChoice,
  whereWords,
  YOURS,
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
    { provider: "Meta", models: [llama] },
  ],
  problems: [],
};

describe("pickerGroups", () => {
  it("lists your profiles first, then each company's models", () => {
    const groups = pickerGroups(DATA, "", ALL);
    expect(groups.map((group) => group.title)).toEqual([YOURS_TITLE, "Anthropic", "Meta"]);
    expect(groups[0]?.lines[0]?.model?.name).toBe("Claude Sonnet 4.5");
  });

  it("finds a profile by the model it points to, and a model by a way to call it", () => {
    expect(flatLines(pickerGroups(DATA, "team", ALL)).map((line) => line.kind)).toEqual(["profile"]);
    expect(flatLines(pickerGroups(DATA, "sonnet global", ALL)).map((line) => line.kind)).toEqual(["model"]);
  });

  it("narrows to a company, or to your profiles", () => {
    expect(pickerGroups(DATA, "", "Meta").map((group) => group.title)).toEqual(["Meta"]);
    expect(pickerGroups(DATA, "", YOURS).map((group) => group.title)).toEqual([YOURS_TITLE]);
  });

  it("offers an ID or ARN nothing matches as typed", () => {
    const [group] = pickerGroups(DATA, "us.amazon.nova-premier-v1:0", ALL);
    expect(group?.lines[0]?.kind).toBe("typed");
    expect(pickerGroups(DATA, "gpt five", ALL)).toEqual([]);
    expect(looksLikeAnId(TEAM) && !looksLikeAnId("sonnet")).toBe(true);
  });
});

describe("what is picked", () => {
  it("picks a model's usual way to call it, never one of your profiles", () => {
    const line = flatLines(pickerGroups(DATA, "", "Anthropic"))[0];
    expect(line && pickedId(linePicked(line))).toBe(`apac.${SONNET}`);
  });

  it("marks a model picked through any of its ways, and a profile only through itself", () => {
    const [profile, line] = flatLines(pickerGroups(DATA, "sonnet", ALL));
    const throughGlobal = findPicked(DATA, `global.${SONNET}`);
    expect(line && isLinePicked(line, throughGlobal)).toBe(true);
    expect(profile && isLinePicked(profile, throughGlobal)).toBe(false);
    expect(profile && isLinePicked(profile, findPicked(DATA, TEAM))).toBe(true);
  });

  it("finds a route by what it sends, else keeps the text", () => {
    expect(findPicked(DATA, TEAM).route?.label).toBe("agent-sonnet-team");
    expect(findPicked(DATA, "openai-thing").typed).toBe("openai-thing");
    expect(defaultRoute(sonnet)?.label).toBe("Asia Pacific");
  });

  it("offers only quick picks that can call tools", () => {
    expect(quickPickModels(DATA).map((each) => each.model.name)).toEqual(["Claude Sonnet 4.5"]);
  });

  it("has a chip for your profiles and each company", () => {
    expect(companyChips(DATA).map((chip) => chip.title)).toEqual(["All", "Your profiles", "Anthropic", "Meta"]);
  });
});

describe("where requests go", () => {
  it("says it in words", () => {
    const [near, global, yours] = sonnet.routes;
    expect(near && whereWords(near)).toBe("Stays in Asia Pacific regions");
    expect(global && routeChoice(global)).toBe("Anywhere (Global)");
    expect(yours && routeChoice(yours)).toBe("agent-sonnet-team");
    const onDemand = llama.routes[0];
    expect(onDemand && routeChoice(onDemand)).toBe("Only ap-south-1");
  });

  it("weighs Global's price against leaving the geography", () => {
    expect(globalTradeOff(sonnet)).toBe(
      "Global is 9% cheaper, but may send what the agent reads outside Asia Pacific.",
    );
    expect(globalTradeOff(llama)).toBe("");
  });
});
