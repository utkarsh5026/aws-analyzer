/**
 * The pure side of Bedrock chat's models page: its address on the server, whether a command page draws it, a route's
 * tone and price in words, the cheapest way to call a model, which company a provider's logo is, and the search and
 * company filter. Vitest checks it.
 */

import type { ModelRoute, PageModel, Provider } from "../api/models";

export const MODELS_SERVICE = "bedrock_chat";
export const MODELS_COMMAND = "models";
export const ALL_COMPANIES = "";

export type RouteTone = "region" | "geography" | "global" | "yours";

const GLOBAL = "Global";
const CENTS_UNDER = 0.1;
const SMALL_PRICE_DIGITS = 3;
const PRICE_DIGITS = 2;

const LOGO_WORDS: [string, string][] = [
  ["anthropic", "anthropic"],
  ["amazon", "amazon"],
  ["meta", "meta"],
  ["mistral", "mistral"],
  ["deepseek", "deepseek"],
  ["qwen", "qwen"],
  ["alibaba", "qwen"],
  ["minimax", "minimax"],
  ["moonshot", "moonshot"],
  ["kimi", "moonshot"],
  ["nvidia", "nvidia"],
  ["google", "google"],
  ["openai", "openai"],
  ["zhipu", "zhipu"],
  ["z.ai", "zhipu"],
];

/** Whether the page draws this command itself (Bedrock chat's models). */
export function isModelsCommand(service: string, command: string): boolean {
  return service === MODELS_SERVICE && command === MODELS_COMMAND;
}

/** The server's address for the models: '/api/bedrock_chat/models?match=claude'; `refresh` lists them afresh. */
export function modelsAddress(match: string | undefined, refresh = false): string {
  const query = new URLSearchParams();
  const text = (match ?? "").trim();
  if (text) query.set("match", text);
  if (refresh) query.set("refresh", "true");
  const rest = query.toString();
  return rest ? `/api/bedrock_chat/models?${rest}` : "/api/bedrock_chat/models";
}

/** How a route's tag is coloured: this region, a geography, Global, or one of your profiles. */
export function routeTone(route: ModelRoute): RouteTone {
  if (route.kind === "yours") return "yours";
  if (route.kind === "on demand") return "region";
  return route.label === GLOBAL ? "global" : "geography";
}

/** 0.035 -> '$0.035', 0.24 -> '$0.24', 5 -> '$5.00', null -> '–' (as the notebook's table writes them). */
export function dollars(price: number | null): string {
  if (price === null) return "–";
  const digits = price > 0 && price < CENTS_UNDER ? SMALL_PRICE_DIGITS : PRICE_DIGITS;
  return `$${price.toFixed(digits)}`;
}

/** '$1.00 / $5.00', or '–' when the price table hasn't got it. */
export function priceText(route: ModelRoute): string {
  if (route.price_in === null && route.price_out === null) return "–";
  return `${dollars(route.price_in)} / ${dollars(route.price_out)}`;
}

/** The route with the lowest input price, the way models() calls it on a tie; null when none is priced. */
export function cheapestRoute(model: PageModel): ModelRoute | null {
  let best: ModelRoute | null = null;
  for (const route of model.routes) {
    if (route.price_in === null) continue;
    const isCheaper = best === null || route.price_in < (best.price_in ?? Number.POSITIVE_INFINITY);
    const isTiedDefault = best !== null && route.price_in === best.price_in && route.is_default;
    if (isCheaper || isTiedDefault) best = route;
  }
  return best;
}

/** Whether a model's routes cost different amounts, so 'cheapest' says something. */
export function pricesDiffer(model: PageModel): boolean {
  const prices = new Set(model.routes.filter((route) => route.price_in !== null).map((route) => route.price_in));
  return prices.size > 1;
}

/** The lowest input price among a company's models, or null. */
export function lowestPrice(provider: Provider): number | null {
  const prices = provider.models.flatMap((model) =>
    model.routes.map((route) => route.price_in).filter((price): price is number => price !== null),
  );
  return prices.length ? Math.min(...prices) : null;
}

/** Which logo a provider's name is ('Mistral AI' -> 'mistral'), '' when there's none for it. */
export function logoOf(provider: string): string {
  const name = provider.toLowerCase();
  const found = LOGO_WORDS.find(([word]) => name.includes(word));
  return found ? found[1] : "";
}

/** 'Mistral AI' -> 'M': what stands in for a logo there's none of. */
export function monogram(provider: string): string {
  return (provider.trim()[0] ?? "?").toUpperCase();
}

function modelMatches(model: PageModel, words: string[], provider: string): boolean {
  const routeText = model.routes.map((route) => `${route.invoke_id} ${route.label}`).join(" ");
  const text = `${model.name} ${model.id} ${provider} ${routeText}`.toLowerCase();
  return words.every((word) => text.includes(word));
}

/** The companies and models the search and company filter keep; a company with no model left is left out. */
export function shownProviders(providers: Provider[], query: string, company: string): Provider[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown: Provider[] = [];
  for (const provider of providers) {
    if (company && provider.provider !== company) continue;
    const models = provider.models.filter((model) => modelMatches(model, words, provider.provider));
    if (models.length) shown.push({ ...provider, models });
  }
  return shown;
}

/** The model in use and the way it's called: 'Claude Haiku 4.5 · US'; '' when none listed is. */
export function inUseWords(providers: Provider[]): string {
  for (const provider of providers) {
    for (const model of provider.models) {
      const route = model.routes.find((each) => each.in_use);
      if (route) return `${model.name} · ${route.label}`;
    }
  }
  return "";
}
