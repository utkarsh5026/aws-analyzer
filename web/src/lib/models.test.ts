import { describe, expect, it } from "vitest";
import type { ModelRoute, PageModel, Provider } from "../api/models";
import {
  cheapestRoute,
  dollars,
  inUseWords,
  isModelsCommand,
  logoOf,
  lowestPrice,
  modelsAddress,
  monogram,
  pricesDiffer,
  priceText,
  routeTone,
  shownProviders,
} from "./models";

function route(label: string, priceIn: number | null, more: Partial<ModelRoute> = {}): ModelRoute {
  return {
    invoke_id: `${label.toLowerCase()}.anthropic.claude-haiku-4-5`,
    kind: "cross-region",
    label,
    sends_to: "any region",
    price_in: priceIn,
    price_out: priceIn === null ? null : priceIn * 5,
    is_default: false,
    in_use: false,
    ...more,
  };
}

function model(name: string, routes: ModelRoute[]): PageModel {
  return { id: name.toLowerCase().replaceAll(" ", "-"), name, status: "ACTIVE", in_use: false, routes };
}

const HAIKU_US = route("US", 1.1, { is_default: true, in_use: true });
const HAIKU_GLOBAL = route("Global", 1);
const NOVA_HERE = route("This region", 0.035, { kind: "on demand", invoke_id: "amazon.nova-micro-v1:0" });
const HAIKU = model("Claude Haiku 4.5", [HAIKU_US, HAIKU_GLOBAL]);
const NOVA = model("Nova Micro", [NOVA_HERE]);
const ANTHROPIC: Provider = { provider: "Anthropic", models: [HAIKU] };
const AMAZON: Provider = { provider: "Amazon", models: [NOVA] };
const PROVIDERS: Provider[] = [ANTHROPIC, AMAZON];

describe("the models page", () => {
  it("draws only Bedrock chat's models command", () => {
    expect(isModelsCommand("bedrock_chat", "models")).toBe(true);
    expect(isModelsCommand("bedrock_chat", "inference_profiles")).toBe(false);
    expect(isModelsCommand("s3", "models")).toBe(false);
  });

  it("asks the server with the match when there is one", () => {
    expect(modelsAddress(undefined)).toBe("/api/bedrock_chat/models");
    expect(modelsAddress("  ")).toBe("/api/bedrock_chat/models");
    expect(modelsAddress("claude")).toBe("/api/bedrock_chat/models?match=claude");
    expect(modelsAddress("", true)).toBe("/api/bedrock_chat/models?refresh=true");
  });

  it("tones a route by where it sends requests", () => {
    expect(routeTone(NOVA_HERE)).toBe("region");
    expect(routeTone(HAIKU_US)).toBe("geography");
    expect(routeTone(HAIKU_GLOBAL)).toBe("global");
    expect(routeTone(route("support-chatbot", 4.4, { kind: "yours" }))).toBe("yours");
  });

  it("writes prices as the notebook's table does", () => {
    expect(dollars(0.035)).toBe("$0.035");
    expect(dollars(0.24)).toBe("$0.24");
    expect(dollars(5)).toBe("$5.00");
    expect(dollars(null)).toBe("–");
    expect(priceText(HAIKU_GLOBAL)).toBe("$1.00 / $5.00");
    expect(priceText(route("US", null))).toBe("–");
  });

  it("finds the cheapest way to call a model, the default on a tie", () => {
    expect(cheapestRoute(HAIKU)?.label).toBe("Global");
    expect(pricesDiffer(HAIKU)).toBe(true);
    const tied = model("Llama", [route("Global", 0.24), route("US", 0.24, { is_default: true })]);
    expect(cheapestRoute(tied)?.label).toBe("US");
    expect(pricesDiffer(tied)).toBe(false);
    expect(cheapestRoute(model("New", [route("Global", null)]))).toBeNull();
  });

  it("gives each company the lowest price among its models", () => {
    expect(lowestPrice(ANTHROPIC)).toBe(1);
    expect(lowestPrice({ provider: "Meta", models: [] })).toBeNull();
  });

  it("knows a company's logo by its name, else a letter", () => {
    expect(logoOf("Anthropic")).toBe("anthropic");
    expect(logoOf("Mistral AI")).toBe("mistral");
    expect(logoOf("Cohere")).toBe("");
    expect(monogram("Cohere")).toBe("C");
  });

  it("searches names, IDs, companies and profiles, and filters by company", () => {
    expect(shownProviders(PROVIDERS, "", "").length).toBe(2);
    expect(shownProviders(PROVIDERS, "haiku global", "").map((each) => each.provider)).toEqual(["Anthropic"]);
    expect(shownProviders(PROVIDERS, "amazon", "").map((each) => each.provider)).toEqual(["Amazon"]);
    expect(shownProviders(PROVIDERS, "", "Amazon").map((each) => each.provider)).toEqual(["Amazon"]);
    expect(shownProviders(PROVIDERS, "nothing-like-it", "")).toEqual([]);
  });

  it("names the model in use and how it's called", () => {
    expect(inUseWords(PROVIDERS)).toBe("Claude Haiku 4.5 · US");
    expect(inUseWords([AMAZON])).toBe("");
  });
});
