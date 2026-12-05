/**
 * The pure side of the Agent page's model picker (ui/agent/ModelPicker.tsx): the region's Bedrock models as the
 * list shows them, your inference profiles first, each naming the model it points to, then each company's models,
 * narrowed by the search box and a company chip; the way to call a model when nothing says otherwise; what is picked
 * now; and where each way sends requests, in words. A search that finds nothing but looks like a model ID or ARN
 * offers itself as typed. Vitest checks it.
 */

import type { AgentModels, PickerCompany, PickerModel, QuickPick } from "../api/agent";
import type { ModelRoute } from "../api/models";
import { routeTone } from "./models";

export const ALL = "";
export const YOURS = "yours";
export const YOURS_TITLE = "Your inference profiles";
const GLOBAL = "Global";
const PERCENT = 100;
const LOOKS_LIKE_AN_ID = /^[\w.:/-]+[.:/][\w.:/-]+$/;

/** One line of the list: a model, one of your profiles (with the model it points to), or text used as typed. */
export interface PickerLine {
  key: string;
  kind: "model" | "profile" | "typed";
  /** The model, or the one a profile points to; null for text used as typed. */
  model: PickerModel | null;
  /** The profile's route; null for a model, whose ways to call it are picked beside the list. */
  route: ModelRoute | null;
  company: string;
  /** The company that makes the model (for a profile, the model it points to); '' for text typed. */
  maker: string;
  /** What a typed line sends as model=. */
  typed: string;
}

export interface PickerGroup {
  title: string;
  company: string;
  lines: PickerLine[];
}

/** What's picked: a model (null for an ID typed) and the way to call it, or the text typed. */
export interface Picked {
  model: PickerModel | null;
  route: ModelRoute | null;
  typed: string;
}

/** The way to call a model when nothing says otherwise: the one models() calls it by, else the first. */
export function defaultRoute(model: PickerModel): ModelRoute | null {
  return model.routes.find((route) => route.is_default) ?? model.routes[0] ?? null;
}

/** The ways to call a model other than through your profiles, which are lines of their own. */
export function sharedRoutes(model: PickerModel): ModelRoute[] {
  return model.routes.filter((route) => route.kind !== "yours");
}

/** The way a model is called when picked from its line: its default, unless that's one of your profiles. */
export function modelRoute(model: PickerModel): ModelRoute | null {
  const route = defaultRoute(model);
  if (route?.kind !== "yours") return route;
  return sharedRoutes(model)[0] ?? route;
}

function profileLines(companies: PickerCompany[]): PickerLine[] {
  const lines: PickerLine[] = [];
  for (const company of companies) {
    for (const model of company.models) {
      for (const route of model.routes) {
        if (route.kind !== "yours") continue;
        lines.push({
          key: `p:${route.invoke_id}`,
          kind: "profile",
          model,
          route,
          company: YOURS,
          maker: company.provider,
          typed: "",
        });
      }
    }
  }
  return lines;
}

function modelLines(company: PickerCompany): PickerLine[] {
  const shown = company.models.filter((model) => sharedRoutes(model).length > 0);
  return shown.map((model) => ({
    key: `m:${model.id}`,
    kind: "model",
    model,
    route: null,
    company: company.provider,
    maker: company.provider,
    typed: "",
  }));
}

function lineText(line: PickerLine): string {
  const model = line.model;
  if (!model) return line.typed;
  const routes = line.route ? [line.route] : sharedRoutes(model);
  const routeText = routes.map((route) => `${route.label} ${route.invoke_id}`).join(" ");
  const company = line.company === YOURS ? YOURS_TITLE : line.company;
  return `${model.name} ${model.id} ${company} ${routeText}`.toLowerCase();
}

function matches(line: PickerLine, words: string[]): boolean {
  const text = lineText(line);
  return words.every((word) => text.includes(word));
}

/** The companies' chips: everything, your profiles when there are any, then each company. */
export function companyChips(data: AgentModels): { key: string; title: string }[] {
  const chips = [{ key: ALL, title: "All" }];
  if (profileLines(data.providers).length) chips.push({ key: YOURS, title: "Your profiles" });
  for (const company of data.providers) {
    if (modelLines(company).length) chips.push({ key: company.provider, title: company.provider });
  }
  return chips;
}

/** Whether text no line matched could be a model ID or an ARN, to be sent as typed. */
export function looksLikeAnId(text: string): boolean {
  return LOOKS_LIKE_AN_ID.test(text.trim());
}

/** The list's groups for what's typed in the search box and the company chip picked; empty ones are left out. */
export function pickerGroups(data: AgentModels, query: string, company: string): PickerGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups: PickerGroup[] = [];
  const profiles = profileLines(data.providers).filter((line) => matches(line, words));
  if (profiles.length && (company === ALL || company === YOURS)) {
    groups.push({ title: YOURS_TITLE, company: YOURS, lines: profiles });
  }
  for (const each of data.providers) {
    if (company !== ALL && company !== each.provider) continue;
    const lines = modelLines(each).filter((line) => matches(line, words));
    if (lines.length) groups.push({ title: each.provider, company: each.provider, lines });
  }
  const typed = query.trim();
  if (!groups.length && looksLikeAnId(typed)) {
    const line: PickerLine = {
      key: `t:${typed}`,
      kind: "typed",
      model: null,
      route: null,
      company: "",
      maker: "",
      typed,
    };
    groups.push({ title: "Use as typed", company: "", lines: [line] });
  }
  return groups;
}

/** Every line of the groups, in order, for the arrow keys. */
export function flatLines(groups: PickerGroup[]): PickerLine[] {
  return groups.flatMap((group) => group.lines);
}

/** The model and way to call it that `invokeId` names, or the text itself when the list hasn't got it. */
export function findPicked(data: AgentModels | null, invokeId: string): Picked {
  for (const company of data?.providers ?? []) {
    for (const model of company.models) {
      const route = model.routes.find((each) => each.invoke_id === invokeId);
      if (route) return { model, route, typed: "" };
    }
  }
  return { model: null, route: null, typed: invokeId };
}

/** Whether a line is what's picked: a profile by its route, a model by any of its ways but your profiles. */
export function isLinePicked(line: PickerLine, picked: Picked): boolean {
  if (line.kind === "typed") return line.typed === picked.typed;
  if (line.kind === "profile") return line.route?.invoke_id === picked.route?.invoke_id;
  const isOneOfItsWays = picked.route?.kind !== "yours";
  return line.model !== null && line.model.id === picked.model?.id && isOneOfItsWays;
}

/** What a line picks: a profile's route, a model's usual way to call it, or the text typed. */
export function linePicked(line: PickerLine): Picked {
  if (line.kind === "typed" || !line.model) return { model: null, route: null, typed: line.typed };
  return { model: line.model, route: line.route ?? modelRoute(line.model), typed: "" };
}

/** What model= the picked thing sends: the route's ID or ARN, or the text typed. */
export function pickedId(picked: Picked): string {
  return picked.route?.invoke_id ?? picked.typed;
}

/** The quick picks with the models they are; one the list hasn't got (or that can't call tools) is left out. */
export function quickPickModels(data: AgentModels): { pick: QuickPick; model: PickerModel }[] {
  const found: { pick: QuickPick; model: PickerModel }[] = [];
  for (const pick of data.picks) {
    const model = data.providers.flatMap((company) => company.models).find((each) => each.id === pick.model_id);
    if (model?.calls_tools && sharedRoutes(model).length) found.push({ pick, model });
  }
  return found;
}

/** Where a way to call a model sends requests: 'Stays in Asia Pacific regions', 'May go to any AWS region'. */
export function whereWords(route: ModelRoute): string {
  const tone = routeTone(route);
  if (tone === "region") return `Stays in ${route.sends_to}`;
  if (tone === "global") return "May go to any AWS region";
  if (tone === "geography") return `Stays in ${route.label} regions`;
  return route.sends_to ? `Your profile: sends to ${route.sends_to}` : "Your profile, tagged for your cost reports";
}

/** A way to call a model on the switch under the field: 'Stay in Asia Pacific', 'Anywhere (Global)', 'Only ap-south-1'. */
export function routeChoice(route: ModelRoute): string {
  const tone = routeTone(route);
  if (tone === "region") return `Only ${route.sends_to}`;
  if (tone === "global") return "Anywhere (Global)";
  if (tone === "geography") return `Stay in ${route.label}`;
  return route.label;
}

/** What Global saves against the geography's profile, and what it gives up; '' when it saves nothing. */
export function globalTradeOff(model: PickerModel): string {
  const global = model.routes.find((route) => route.kind === "cross-region" && route.label === GLOBAL);
  const near = model.routes.find((route) => routeTone(route) === "geography");
  if (!global || !near || global.price_in === null || near.price_in === null || global.price_in >= near.price_in) {
    return "";
  }
  const saving = Math.round((1 - global.price_in / near.price_in) * PERCENT);
  return `Global is ${saving}% cheaper, but may send what the agent reads outside ${near.label}.`;
}
