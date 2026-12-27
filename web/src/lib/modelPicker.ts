/**
 * The pure side of the Agent page's model menu (ui/agent/ModelMenu.tsx, ModelPicker.tsx): the region's Bedrock models
 * as one list, the ones worth starting with first, then your inference profiles, each naming the model it points to,
 * then each company's; how far requests may travel (this region, its geography, anywhere), picked once for the whole
 * list, and the way each model is called within it; the words for each line and for the button that opens the menu. A
 * search that finds nothing but looks like a model ID or ARN offers itself as typed. Vitest checks it.
 */

import type { AgentModels, PickerModel } from "../api/agent";
import type { ModelRoute } from "../api/models";
import { type RouteTone, routeTone } from "./models";

export const YOURS_TITLE = "Your inference profiles";
export const SUGGESTED_TITLE = "Suggested";
export const TYPED_TITLE = "Use as typed";
const PERCENT = 100;
const LOOKS_LIKE_AN_ID = /^[\w.:/-]+[.:/][\w.:/-]+$/;
const BEDROCK = "bedrock";
const NAMED_FAMILIES = /^(claude|nova)-/;
const IS_NUMBER = /^\d+$/;

/** How far a model's requests may travel, from the nearest to the farthest. */
export type Reach = Exclude<RouteTone, "yours">;
const REACHES: Reach[] = ["region", "geography", "global"];

/** One line of the list, and what a click on it sends as model=. */
export interface PickerLine {
  key: string;
  kind: "model" | "profile" | "typed";
  /** The model's name, your profile's, or the text typed. */
  name: string;
  /** What's worth knowing under the name; '' for nothing. */
  note: string;
  /** Whether the note is a warning: it goes farther than asked, or can't be picked. */
  isWarning: boolean;
  /** The company that makes the model; '' for text typed. */
  maker: string;
  /** The way it's called; null for text used as typed, or a model that can't be picked. */
  route: ModelRoute | null;
  /** What model= is sent; '' when it can't be picked. */
  sends: string;
}

export interface PickerGroup {
  title: string;
  lines: PickerLine[];
}

export interface ReachChoice {
  reach: Reach;
  title: string;
}

interface Listed {
  model: PickerModel;
  maker: string;
}

/** The ways to call a model other than through your profiles, which are lines of their own. */
export function sharedRoutes(model: PickerModel): ModelRoute[] {
  return model.routes.filter((route) => route.kind !== "yours");
}

function everyModel(data: AgentModels): Listed[] {
  return data.providers.flatMap((company) => company.models.map((model) => ({ model, maker: company.provider })));
}

function routeReach(route: ModelRoute): number {
  return REACHES.indexOf(routeTone(route) as Reach);
}

/** The reaches the region's models offer, nearest first: 'Only us-east-1', 'US regions', 'Anywhere'. */
export function reachChoices(data: AgentModels): ReachChoice[] {
  const routes = everyModel(data).flatMap(({ model }) => (model.calls_tools ? sharedRoutes(model) : []));
  const near = routes.find((route) => routeTone(route) === "geography");
  const titles: Record<Reach, string> = {
    region: `Only ${data.region}`,
    geography: `${near?.label ?? ""} regions`,
    global: "Anywhere",
  };
  const offered = REACHES.filter((reach) => routes.some((route) => routeTone(route) === reach));
  return offered.map((reach) => ({ reach, title: titles[reach] }));
}

/** Where to start: how far the model in use goes, else its geography, the usual way, else the nearest offered. */
export function startingReach(data: AgentModels): Reach {
  const offered = reachChoices(data).map((choice) => choice.reach);
  const inUse = everyModel(data)
    .flatMap(({ model }) => sharedRoutes(model))
    .find((route) => route.invoke_id === data.in_use);
  const wanted = inUse ? (routeTone(inUse) as Reach) : "geography";
  return offered.includes(wanted) ? wanted : (offered[0] ?? "region");
}

/**
 * The way to call a model that keeps within `reach`: Global when anywhere will do, else its usual way when that's
 * within it, else the farthest that is. A model with no way that near gets its nearest one, which `isBeyond` tells.
 */
export function routeWithin(model: PickerModel, reach: Reach): ModelRoute | null {
  const nearestFirst = [...sharedRoutes(model)].sort((one, other) => routeReach(one) - routeReach(other));
  const within = nearestFirst.filter((route) => !isBeyond(route, reach));
  const farthest = within.at(-1) ?? nearestFirst[0] ?? null;
  if (reach === "global") return farthest;
  return within.find((route) => route.is_default) ?? farthest;
}

/** Whether a way to call a model may send requests farther than asked. */
export function isBeyond(route: ModelRoute, reach: Reach): boolean {
  return routeReach(route) > REACHES.indexOf(reach);
}

/** Where a way to call a model sends requests: 'only us-east-1', 'US regions', 'any AWS region'. */
export function goesTo(route: ModelRoute): string {
  const tone = routeTone(route);
  if (tone === "region") return `only ${route.sends_to}`;
  if (tone === "global") return "any AWS region";
  if (tone === "geography") return `${route.label} regions`;
  return route.sends_to || "where your profile points";
}

function modelLine({ model, maker }: Listed, reach: Reach, why = ""): PickerLine {
  const base = { key: `m:${model.id}`, kind: "model" as const, name: model.name, maker };
  if (!model.calls_tools) {
    return { ...base, note: "Can't call tools, which the agent needs", isWarning: true, route: null, sends: "" };
  }
  const route = routeWithin(model, reach);
  const isFar = route !== null && isBeyond(route, reach);
  const isLegacy = model.status !== "ACTIVE";
  const note = isFar ? `Goes to ${goesTo(route)}` : isLegacy ? "Legacy: AWS is retiring it" : why;
  return { ...base, note, isWarning: isFar || isLegacy, route, sends: route?.invoke_id ?? "" };
}

function profileLines(data: AgentModels): PickerLine[] {
  return everyModel(data).flatMap(({ model, maker }) =>
    model.routes
      .filter((route) => route.kind === "yours")
      .map((route) => ({
        key: `p:${route.invoke_id}`,
        kind: "profile" as const,
        name: route.label,
        note: model.calls_tools ? `Calls ${model.name}` : `Calls ${model.name}, which can't call tools`,
        isWarning: !model.calls_tools,
        maker,
        route,
        sends: model.calls_tools ? route.invoke_id : "",
      })),
  );
}

/** The models worth starting with, each with why; one the list hasn't got (or that can't call tools) is left out. */
function suggestedLines(data: AgentModels, reach: Reach): PickerLine[] {
  const listed = everyModel(data);
  return data.picks.flatMap((pick) => {
    const found = listed.find(({ model }) => model.id === pick.model_id);
    if (!found?.model.calls_tools || !sharedRoutes(found.model).length) return [];
    return [modelLine(found, reach, pick.title)];
  });
}

/** Whether text no line matched could be a model ID or an ARN, to be sent as typed. */
export function looksLikeAnId(text: string): boolean {
  return LOOKS_LIKE_AN_ID.test(text.trim());
}

function typedGroup(typed: string): PickerGroup {
  const line: PickerLine = {
    key: `t:${typed}`,
    kind: "typed",
    name: typed,
    note: "Sent to Bedrock as it is",
    isWarning: false,
    maker: "",
    route: null,
    sends: typed,
  };
  return { title: TYPED_TITLE, lines: [line] };
}

/** The whole list, before anything is typed: suggested, yours, then each company's other models the agent can use. */
function everyGroup(data: AgentModels, reach: Reach): PickerGroup[] {
  const suggested = suggestedLines(data, reach);
  const shown = new Set(suggested.map((line) => line.key));
  const companies = data.providers.map((company) => ({
    title: company.provider,
    lines: company.models
      .filter((model) => model.calls_tools && sharedRoutes(model).length > 0)
      .map((model) => modelLine({ model, maker: company.provider }, reach))
      .filter((line) => !shown.has(line.key)),
  }));
  return [
    { title: SUGGESTED_TITLE, lines: suggested },
    { title: YOURS_TITLE, lines: profileLines(data) },
    ...companies,
  ];
}

function searchedGroups(data: AgentModels, words: string[], reach: Reach): PickerGroup[] {
  const matches = (...texts: string[]) => {
    const text = texts.join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const profiles = profileLines(data).filter((line) => matches(line.name, line.note, line.maker, line.sends, "yours"));
  const companies = data.providers.map((company) => ({
    title: company.provider,
    lines: company.models
      .filter((model) => sharedRoutes(model).length > 0)
      .filter((model) =>
        matches(model.name, model.id, company.provider, ...sharedRoutes(model).map((route) => route.invoke_id)),
      )
      .map((model) => modelLine({ model, maker: company.provider }, reach)),
  }));
  return [{ title: YOURS_TITLE, lines: profiles }, ...companies];
}

/** The list for what's typed in the search box and how far requests may travel; empty groups are left out. */
export function pickerGroups(data: AgentModels, query: string, reach: Reach): PickerGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return everyGroup(data, reach).filter((group) => group.lines.length > 0);
  const groups = searchedGroups(data, words, reach).filter((group) => group.lines.length > 0);
  if (!groups.length && looksLikeAnId(query)) return [typedGroup(query.trim())];
  return groups;
}

/** Every line of the groups, in order, for the arrow keys. */
export function flatLines(groups: PickerGroup[]): PickerLine[] {
  return groups.flatMap((group) => group.lines);
}

/** How many models are left out of the list because they can't call tools; a search still finds them. */
export function leftOut(data: AgentModels): number {
  return everyModel(data).filter(({ model }) => !model.calls_tools && sharedRoutes(model).length > 0).length;
}

/** What going anywhere saves on the models suggested, and what it gives up; '' when it saves nothing. */
export function anywhereNote(data: AgentModels): string {
  for (const pick of data.picks) {
    const model = everyModel(data).find((each) => each.model.id === pick.model_id)?.model;
    const near = model?.routes.find((route) => routeTone(route) === "geography");
    const far = model?.routes.find((route) => routeTone(route) === "global");
    if (!near?.price_in || !far?.price_in || far.price_in >= near.price_in) continue;
    const saving = Math.round((1 - far.price_in / near.price_in) * PERCENT);
    return `Anywhere is about ${saving}% cheaper, but what the agent reads may leave ${near.label} regions.`;
  }
  return "";
}

/** 'claude-haiku-4-5' -> 'Claude Haiku 4.5': a model family's words, its version's numbers joined by a point. */
function familyName(family: string): string {
  const words: string[] = [];
  let endsInNumber = false;
  for (const word of family.split("-")) {
    const isNumber = IS_NUMBER.test(word);
    if (isNumber && endsInNumber) words.push(`${words.pop()}.${word}`);
    else words.push(word.charAt(0).toUpperCase() + word.slice(1));
    endsInNumber = isNumber;
  }
  return words.join(" ");
}

/** The model in use as the button names it: a Bedrock family in words, a profile by its last part, else as given. */
export function modelTitle(provider: string, model: string): string {
  if (provider !== BEDROCK) return model;
  if (NAMED_FAMILIES.test(model)) return familyName(model);
  return model.split("/").at(-1) ?? model;
}
