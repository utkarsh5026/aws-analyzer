/**
 * Where each route sends a call, as the server worked it out (apigateway/analysis/overview.py): the routes on the left,
 * a card each with its method, who may call it and its numbers; the backends they call on the right, a Lambda function
 * opening its page. A route that fails has a red wire, and one whose backend outlasts what API Gateway waits ends at a
 * box that says so. The wires are one SVG over the cards, as thick as the route is busy, drawn as the cards are laid out;
 * dots go along them, more on a busier one, the share that fails red and turned back at the backend.
 */

import type { LucideIcon } from "lucide-preact";
import { Box, Cloud, Globe, Lock, LockOpen, Network } from "lucide-preact";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ApiPage, Backend, RouteLine } from "../../api/apigateway";
import { mappedBackends, mappedRoutes, routeNumbersWords } from "../../lib/apiPage";
import { backendRoute } from "../../lib/links";
import { type Curve, dotsFor, type Flow, wirePath } from "../../lib/traffic";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { TRAFFIC_WORDS, Traffic } from "../Traffic";

const THINNEST = 1.4;
const THICKEST = 4;
const MOST_ROUTES = 14;

const KIND_ICONS: Record<string, LucideIcon> = { HTTP: Globe, "AWS service": Cloud, "VPC link": Network };

const MAP = [
  "aa-api-map tw:relative tw:grid tw:grid-cols-[minmax(280px,1.6fr)_minmax(70px,.7fr)_minmax(190px,1fr)]",
  "tw:items-center",
].join(" ");
const CARD = [
  "aa-api-route tw:relative tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:gap-x-2.5 tw:items-center",
  "tw:rounded-[10px] tw:border tw:border-line-2 tw:bg-paper tw:py-1.5 tw:px-3 tw:min-w-0",
  "tw:[&.aa-tone-bad]:border-[color-mix(in_srgb,var(--bad)_45%,var(--surface))] tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const METHOD = [
  "aa-api-method tw:w-[58px] tw:py-px tw:rounded-md tw:text-center tw:font-mono tw:text-[.68rem] tw:font-semibold",
  "tw:bg-paper-2 tw:text-muted",
].join(" ");
const METHOD_LOOKS: Record<string, string> = {
  GET: "tw:text-accent tw:bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]",
  POST: "tw:text-ok tw:bg-[color-mix(in_srgb,var(--ok)_12%,var(--surface))]",
  PUT: "tw:text-warn tw:bg-warn-soft",
  PATCH: "tw:text-warn tw:bg-warn-soft",
  DELETE: "tw:text-bad tw:bg-[color-mix(in_srgb,var(--bad)_12%,var(--surface))]",
};
const BACKEND = [
  "aa-api-backend tw:rounded-[10px] tw:border tw:border-line-2 tw:bg-paper tw:py-2 tw:px-3 tw:min-w-0",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const BACKEND_KIND = [
  "tw:flex tw:items-center tw:gap-1.5 tw:text-[.6rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.07em]",
  "tw:text-muted tw:[&_img]:w-3.5 tw:[&_img]:h-3.5 tw:[&_img]:rounded-[3px]",
].join(" ");
const BACKEND_NAME = [
  "tw:block tw:font-mono tw:text-[.82rem] tw:font-medium tw:text-ink tw:no-underline tw:overflow-hidden",
  "tw:text-ellipsis tw:whitespace-nowrap tw:[a&:hover]:text-accent",
].join(" ");
const WIRE = "aa-api-wire tw:fill-none";
const WIRE_LOOKS: Record<string, string> = {
  ok: "tw:stroke-[color-mix(in_srgb,var(--accent)_55%,var(--line))] tw:[stroke-dasharray:5_7]",
  bad: "aa-bad tw:stroke-bad tw:[stroke-dasharray:5_5]",
  quiet: "aa-quiet tw:stroke-line-2 tw:[stroke-dasharray:2_5]",
};

interface Rect {
  left: number;
  right: number;
  middle: number;
}

function routeKey(route: RouteLine): string {
  return `route-${route.key}`;
}

function backendKey(backend: Backend | string): string {
  return `backend-${typeof backend === "string" ? backend : backend.key}`;
}

function wireTone(route: RouteLine): keyof typeof WIRE_LOOKS {
  if (route.tone === "bad") return "bad";
  return route.calls ? "ok" : "quiet";
}

/** How thick a route's wire is: by its share of the busiest route's calls, on a square root so quiet ones still show. */
export function wireWidth(calls: number | null, busiest: number): number {
  if (!calls || !busiest) return THINNEST;
  return THINNEST + (THICKEST - THINNEST) * Math.sqrt(calls / busiest);
}

function rectOf(element: Element, box: DOMRect): Rect {
  const own = element.getBoundingClientRect();
  return { left: own.left - box.left, right: own.right - box.left, middle: own.top - box.top + own.height / 2 };
}

/** Each card's place in the map, read as it's laid out and again whenever the map changes size. */
function useRects(): [RefObject<HTMLDivElement | null>, Map<string, Rect>] {
  const ref = useRef<HTMLDivElement>(null);
  const [rects, setRects] = useState(new Map<string, Rect>());
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      const found = new Map<string, Rect>();
      for (const card of element.querySelectorAll<HTMLElement>("[data-key]")) {
        found.set(card.dataset.key ?? "", rectOf(card, box));
      }
      setRects(found);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  return [ref, rects];
}

function AuthMark({ route }: { route: RouteLine }) {
  const isNone = route.auth === "none";
  const look = route.is_open ? "tw:text-warn tw:font-semibold" : "tw:text-muted";
  return (
    <span class={`tw:inline-flex tw:items-center tw:gap-1 ${look}`} title={`Who may call it: ${route.auth}`}>
      <Icon of={isNone ? LockOpen : Lock} size={11} />
      {route.is_open ? "open to anyone" : route.auth}
    </span>
  );
}

function RouteCard({ route, step }: { route: RouteLine; step: number }) {
  const tone = route.tone ? ` aa-tone-${route.tone}` : "";
  const numbers = routeNumbersWords(route);
  return (
    <div class={`${CARD}${tone} ${OV_ENTER}`} style={{ "--aa-step": step }} data-key={routeKey(route)}>
      <span class={`${METHOD} ${METHOD_LOOKS[route.method] ?? ""}`}>{route.method}</span>
      <div class="tw:min-w-0">
        <div class="tw:font-mono tw:text-[.84rem] tw:font-semibold tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {route.path}
        </div>
        <div class="tw:flex tw:flex-wrap tw:gap-x-2.5 tw:text-[.72rem]">
          <AuthMark route={route} />
          {numbers ? <span class="tw:text-muted tw:font-mono">{numbers}</span> : null}
        </div>
      </div>
      {route.why ? (
        <span class={`tw:text-[.74rem] tw:font-semibold ${route.tone === "bad" ? "tw:text-bad" : "tw:text-warn"}`}>
          {route.why}
        </span>
      ) : (
        <span />
      )}
    </div>
  );
}

function BackendIcon({ kind }: { kind: string }) {
  if (kind === "Lambda") return <img src="static/icons/lambda.svg" alt="" />;
  return <Icon of={KIND_ICONS[kind] ?? Box} size={12} />;
}

function BackendBox({ backend, step }: { backend: Backend; step: number }) {
  const tone = backend.tone ? ` aa-tone-${backend.tone}` : "";
  const href = backendRoute(backend);
  const routes = `${backend.routes.length} route${backend.routes.length === 1 ? "" : "s"}`;
  const timeout = backend.timeout_s === null ? "" : ` · runs up to ${backend.timeout_s} s`;
  return (
    <div class={`${BACKEND}${tone} ${OV_ENTER}`} style={{ "--aa-step": step }} data-key={backendKey(backend)}>
      <div class={BACKEND_KIND}>
        <BackendIcon kind={backend.kind} />
        {backend.kind === "none" ? "No backend" : backend.kind}
      </div>
      {href ? (
        <a class={BACKEND_NAME} href={href} title={`Open ${backend.label}'s page`}>
          {backend.label}
        </a>
      ) : (
        <span class={BACKEND_NAME}>{backend.label}</span>
      )}
      <div class={`tw:text-[.72rem] ${backend.problem ? "tw:text-bad tw:font-medium" : "tw:text-muted"}`}>
        {backend.problem || `${routes}${timeout}`}
      </div>
    </div>
  );
}

function curveOf(from: Rect, to: Rect): Curve {
  return { startX: from.right, startY: from.middle, endX: to.left - 2, endY: to.middle };
}

/** What moves along each route's wire: dots by its calls, the share that fails turned back (one at least when it fails). */
export function callFlows(routes: RouteLine[], rects: Map<string, Rect>): Flow[] {
  const busiest = Math.max(0, ...routes.map((route) => route.calls ?? 0));
  return routes.flatMap((route) => {
    const from = rects.get(routeKey(route));
    const to = rects.get(backendKey(route.backend));
    if (!(from && to)) return [];
    const isFailing = route.tone === "bad" && Boolean(route.errors_5xx);
    const dots = Math.max(isFailing ? 2 : 0, dotsFor(route.calls, busiest));
    const refused = isFailing ? Math.max(1, Math.round(dots * (route.rate_5xx ?? 0))) : 0;
    return [{ key: route.key, curve: curveOf(from, to), dots, refused, stopsBefore: 4 }];
  });
}

function Wire({ route, from, to, busiest }: { route: RouteLine; from: Rect; to: Rect; busiest: number }) {
  return (
    <path
      class={`${WIRE} ${WIRE_LOOKS[wireTone(route)]}`}
      stroke-width={wireWidth(route.calls, busiest)}
      d={wirePath(curveOf(from, to))}
    />
  );
}

function Wires({ routes, rects }: { routes: RouteLine[]; rects: Map<string, Rect> }) {
  const busiest = Math.max(0, ...routes.map((route) => route.calls ?? 0));
  return (
    <svg
      class="tw:absolute tw:inset-0 tw:w-full tw:h-full tw:overflow-visible tw:pointer-events-none"
      aria-hidden="true"
    >
      {routes.map((route) => {
        const from = rects.get(routeKey(route));
        const to = rects.get(backendKey(route.backend));
        return from && to ? <Wire key={route.key} route={route} from={from} to={to} busiest={busiest} /> : null;
      })}
    </svg>
  );
}

function describeMap(routes: RouteLine[], backends: Backend[]): string {
  const failing = routes.filter((route) => route.tone === "bad").map((route) => route.key);
  const said = `A map of ${routes.length} routes and the ${backends.length} backends they call.`;
  return failing.length ? `${said} Failing: ${failing.join(", ")}.` : said;
}

function Canvas({ routes, backends }: { routes: RouteLine[]; backends: Backend[] }) {
  const [ref, rects] = useRects();
  return (
    <div ref={ref} class={MAP} role="img" aria-label={describeMap(routes, backends)}>
      <Wires routes={routes} rects={rects} />
      <div class="tw:[grid-column:1] tw:[grid-row:1] tw:flex tw:flex-col tw:gap-2 tw:min-w-0">
        {routes.map((route, index) => (
          <RouteCard key={route.key} route={route} step={4 + Math.min(index, 10) / 2} />
        ))}
      </div>
      <div class="tw:[grid-column:3] tw:[grid-row:1] tw:flex tw:flex-col tw:gap-4 tw:justify-center tw:self-stretch">
        {backends.map((backend, index) => (
          <BackendBox key={backend.key} backend={backend} step={5 + Math.min(index, 8) / 2} />
        ))}
      </div>
      <Traffic flows={callFlows(routes, rects)} />
    </div>
  );
}

/** The panel holding the map: each route and the backend it calls, the busiest drawn thickest. */
export function RouteMap({ page, more }: { page: ApiPage; more: string }) {
  const routes = mappedRoutes(page);
  const shown = routes.slice(0, MOST_ROUTES);
  const keys = new Set(shown.map((route) => route.backend));
  const backends = mappedBackends(page).filter((backend) => keys.has(backend.key));
  const note = page.routes_from ? `numbers from ${page.routes_from}` : "no numbers per route";
  return (
    <section class={`${OV_PANEL} aa-api-flow ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Where calls go">
      <div class={OV_PANEL_HEAD}>
        <h2>Where each route sends a call</h2>
        <span>{`${note} · a function opens its page`}</span>
      </div>
      {shown.length ? (
        <>
          <Canvas routes={shown} backends={backends} />
          {page.routes_from ? (
            <p class="tw:mt-2.5 tw:mb-0 tw:text-muted tw:text-[.76rem]">{`${TRAFFIC_WORDS}, the red ones fail`}</p>
          ) : null}
        </>
      ) : (
        <p class={QUIET}>This API has no routes yet: nothing can be called.</p>
      )}
      {routes.length > shown.length ? (
        <p class={`${QUIET} tw:mt-2`}>
          {`and ${routes.length - shown.length} more routes, on `}
          <a href={more}>the Routes tab</a>
        </p>
      ) : null}
    </section>
  );
}
