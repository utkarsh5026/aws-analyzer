/**
 * Ctrl K: jump to anything already read (the services the search has listed: no AWS call), or to a command. An ARN or
 * s3:// path pasted here reads its service's names first when they haven't been, and a path
 * inside a bucket is the first line: the file or folder itself, opened in the S3 browser. Type words, ↑ ↓ to move, Enter to open, Esc or a click outside to close.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "../api/client";
import type { Resource, ResourceIndex, Service } from "../api/types";
import { type Hit as CommandHit, findCommands } from "../lib/find";
import { LAMBDA, openRoute } from "../lib/pages";
import { readPasted } from "../lib/pasted";
import { routeFor } from "../lib/route";
import { rankResources } from "../lib/search";
import { catalog, finderOpen, indexes, keepIndex, openInCodeEditor } from "../state";
import { ServiceIcon } from "./bits";
import { useTypedPlaceholder } from "./typing";
import { type S3Place, useS3Place } from "./useS3Place";

const FINDER_HINTS = [
  "Something already read, or a command…",
  "A name you've read: orders-etl…",
  "A command: errors, largest files…",
];

const T = [
  "aa-t tw:[.aa-palette_li_&_code]:font-semibold tw:[.aa-palette_li_&_span]:text-muted",
  "tw:[.aa-palette_li_&_span]:text-[.85rem]",
].join(" ");
const PALETTE = [
  "aa-palette tw:[:where(&)_code]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:[:where(&)_button]:[font:inherit] tw:[:where(&)_button]:text-inherit tw:[&[hidden]]:hidden",
  "tw:[&_input::-webkit-search-cancel-button]:[filter:grayscale(1)]",
  "tw:[&_input::-webkit-search-cancel-button]:opacity-50 tw:fixed tw:inset-0 tw:z-20 tw:flex",
  "tw:justify-center tw:items-start tw:pt-[12vh] tw:[background:rgba(20,32,28,.32)] tw:[&_input]:w-full",
  "tw:[&_input]:py-3.5 tw:[&_input]:px-4.5 tw:[&_input]:border-0 tw:[&_input]:border-b",
  "tw:[&_input]:border-b-line tw:[&_input]:[background:none] tw:[&_input]:text-ink",
  "tw:[&_input]:text-[1rem] tw:[&_input]:[outline:none] tw:[&_ul]:max-h-[52vh] tw:[&_ul]:m-0",
  "tw:[&_ul]:p-1.5 tw:[&_ul]:overflow-y-auto tw:[&_ul]:list-none tw:[&_li]:grid",
  "tw:[&_li]:grid-cols-[22px_minmax(0,1fr)] tw:[&_li]:gap-[2px_10px] tw:[&_li]:py-[7px]",
  "tw:[&_li]:px-2.5 tw:[&_li]:rounded-lg tw:[&_li]:cursor-pointer tw:[&_li_img]:w-5 tw:[&_li_img]:h-5",
  "tw:[&_li_img]:[grid-row:span_2] tw:[&_li_img]:mt-0.5 tw:[&_li_img]:rounded-sm tw:[&_li_p]:m-0",
  "tw:[&_li_p]:text-muted tw:[&_li_p]:text-[.82rem] tw:[&_li_p]:whitespace-nowrap",
  "tw:[&_li_p]:overflow-hidden tw:[&_li_p]:text-ellipsis tw:[&_li.aa-on]:bg-accent-soft",
].join(" ");
const PALETTE_BOX = [
  "aa-palette-box tw:w-[min(640px,92vw)] tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface",
  "tw:[box-shadow:0_20px_60px_rgba(0,0,0,.25)] tw:overflow-hidden",
].join(" ");
const PALETTE_HINT = [
  "aa-palette-hint tw:m-0 tw:py-[7px] tw:px-4.5 tw:border-t tw:border-t-line tw:text-muted",
  "tw:text-[.75rem]",
].join(" ");

const RESOURCES_EACH = 3;
const RESOURCES_MOST = 6;

interface ResourceHit {
  type: "resource";
  service: Service;
  resource: Resource;
}

interface PlaceHit {
  type: "place";
  service: Service;
  place: S3Place;
}

/** A page of a service's found by its name, such as the code editor. */
interface PageHit {
  type: "page";
  service: Service;
  name: string;
  about: string;
  open: () => void;
}

const EDITOR_NAME = "Code editor";
const EDITOR_ABOUT = "Read several Lambda functions' code together";

function pageHits(services: Service[], query: string): PageHit[] {
  const service = services.find((each) => each.key === LAMBDA);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = `lambda ${EDITOR_NAME} ${EDITOR_ABOUT}`.toLowerCase();
  if (!service || !words.length || !words.every((word) => text.includes(word))) return [];
  return [{ type: "page", service, name: EDITOR_NAME, about: EDITOR_ABOUT, open: () => openInCodeEditor({}) }];
}

type NamedHit = ResourceHit | ({ type: "command" } & CommandHit);
type FinderHit = PlaceHit | PageHit | NamedHit;

function placeHits(services: Service[], place: S3Place): PlaceHit[] {
  const service = services.find((each) => each.key === "s3");
  return place.uri && service ? [{ type: "place", service, place }] : [];
}

function resourceHits(services: Service[], query: string): ResourceHit[] {
  if (!query.trim()) return [];
  const pasted = readPasted(query);
  const words = pasted?.name || query;
  const found: ResourceHit[] = [];
  for (const service of services) {
    const index = indexes.value.get(service.key);
    if (!index || (pasted && service.key !== pasted.service)) continue;
    for (const resource of rankResources(index.resources, words, RESOURCES_EACH)) {
      found.push({ type: "resource", service, resource });
    }
  }
  return found.slice(0, RESOURCES_MOST);
}

/**
 * Reads the names of the service a pasted address points at, when they haven't been: pasting one picks its service, as
 * on the home page. Returns what to say while the address finds nothing ('' when nothing was pasted).
 */
function usePastedService(services: Service[], query: string): string {
  const [failed, setFailed] = useState({ key: "", error: "" });
  const pasted = readPasted(query);
  const service = pasted?.name ? services.find((each) => each.searchable && each.key === pasted.service) : undefined;
  const key = service?.key ?? "";
  const isRead = indexes.value.has(key);

  useEffect(() => {
    if (!key || isRead) return;
    setFailed({ key: "", error: "" });
    api<ResourceIndex>(`api/resources/${encodeURIComponent(key)}`)
      .then(keepIndex)
      .catch((error) => setFailed({ key, error: error instanceof Error ? error.message : String(error) }));
  }, [key, isRead]);

  if (!pasted || !service) return "";
  if (isRead) return `Nothing in ${service.title} is named “${pasted.name}”. It may be in another region or account.`;
  return failed.key === key ? failed.error : `Reading ${service.title}'s names…`;
}

function targetOf(hit: NamedHit): string {
  if (hit.type === "command") return routeFor(hit.service.key, hit.command.name);
  return openRoute(hit.service.key, hit.resource.command, hit.resource.arguments);
}

function keyOf(hit: FinderHit): string {
  if (hit.type === "place") return `p.${hit.place.uri}`;
  if (hit.type === "page") return `g.${hit.name}`;
  return hit.type === "command"
    ? `c.${hit.service.key}.${hit.command.name}`
    : `r.${hit.service.key}.${hit.resource.kind}.${hit.resource.name}`;
}

/** What a line says: its name, what kind of thing it is, and a sentence about it. */
function wordsOf(hit: FinderHit): { name: string; what: string; about: string } {
  if (hit.type === "place") return { name: hit.place.uri, what: hit.place.kind, about: hit.place.about };
  if (hit.type === "page") return { name: hit.name, what: hit.service.title, about: hit.about };
  if (hit.type === "command") {
    return { name: hit.command.name, what: hit.service.title, about: hit.command.about };
  }
  const { name, kind, detail } = hit.resource;
  return { name, what: `${kind} · ${hit.service.title}`, about: detail };
}

interface HitProps {
  id: string;
  hit: FinderHit;
  isPicked: boolean;
  onPick: () => void;
}

function HitLine({ id, hit, isPicked, onPick }: HitProps) {
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isPicked) line.current?.scrollIntoView({ block: "nearest" });
  }, [isPicked]);
  const { name, what, about } = wordsOf(hit);
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the finder's listbox
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the search box (aria-activedescendant)
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box's ↑ ↓ and Enter pick it from the keyboard
    <li ref={line} id={id} class={isPicked ? "aa-on" : ""} role="option" aria-selected={isPicked} onClick={onPick}>
      <ServiceIcon service={hit.service} />
      <div class={T}>
        <code>{name}</code>
        <span>{` · ${what}`}</span>
      </div>
      <p>{about}</p>
    </li>
  );
}

function hitId(index: number): string {
  return `palette-hit-${index}`;
}

function clamp(value: number, highest: number): number {
  return Math.max(0, Math.min(highest, value));
}

export function Finder() {
  const isOpen = finderOpen.value;
  const [query, setQuery] = useState("");
  const placeholder = useTypedPlaceholder(FINDER_HINTS, !isOpen || query !== "");
  const [picked, setPicked] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const services = catalog.value?.services ?? [];
  const commands: FinderHit[] = findCommands(services, query).map((hit) => ({ type: "command", ...hit }));
  const place = useS3Place(isOpen ? query : "", (route) => {
    finderOpen.value = false;
    location.hash = route;
  });
  const found: FinderHit[] = [
    ...placeHits(services, place),
    ...pageHits(services, query),
    ...resourceHits(services, query),
    ...commands,
  ];
  const pastedNote = usePastedService(services, query);
  const note = found.length ? "" : pastedNote;
  const shownPick = clamp(picked, found.length - 1);

  useLayoutEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setPicked(0);
    input.current?.focus();
  }, [isOpen]);

  const close = () => {
    finderOpen.value = false;
  };
  const go = (index: number) => {
    const hit = found[index];
    if (!hit) return;
    if (hit.type === "place") {
      hit.place.open();
      return;
    }
    close();
    if (hit.type === "page") hit.open();
    else location.hash = targetOf(hit);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setPicked(clamp(shownPick + (event.key === "ArrowDown" ? 1 : -1), found.length - 1));
    } else if (event.key === "Enter") {
      go(shownPick);
    } else if (event.key === "Escape") {
      close();
    }
  };
  const outside = (event: MouseEvent) => {
    if (event.target === event.currentTarget) close();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click on the backdrop closes it, as Esc does
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc is the keyboard's way to close it
    <div class={PALETTE} id="palette" hidden={!isOpen} onClick={outside}>
      <div class={PALETTE_BOX} role="dialog" aria-modal="true" aria-label="Search">
        <input
          ref={input}
          id="palette-input"
          type="search"
          aria-controls="palette-list"
          aria-activedescendant={found.length ? hitId(shownPick) : undefined}
          placeholder={placeholder}
          autocomplete="off"
          spellcheck={false}
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setPicked(0);
          }}
          onKeyDown={keys}
        />
        {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the finder's list */}
        <ul id="palette-list" role="listbox">
          {isOpen
            ? found.map((hit, index) => (
                <HitLine
                  id={hitId(index)}
                  key={keyOf(hit)}
                  hit={hit}
                  isPicked={index === shownPick}
                  onPick={() => go(index)}
                />
              ))
            : null}
        </ul>
        {note ? <p class="aa-palette-note tw:m-0 tw:py-3 tw:px-4.5 tw:text-muted">{note}</p> : null}
        <p class={PALETTE_HINT}>
          ↑ ↓ to move · Enter to open · Esc to close · searches names already read; a pasted ARN reads its service
        </p>
      </div>
    </div>
  );
}
