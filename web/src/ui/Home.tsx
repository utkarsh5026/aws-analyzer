/**
 * The home page: search one service at a time. The service picked is the only one read (its listing call, through
 * GET /api/resources); services read before search instantly and their matches show "from memory"; the others are
 * tiles that say so, so reading one is a click. A pasted s3:// path, ARN or console link picks its service by itself.
 * A path inside a bucket is a line of its own, first: the file or folder itself, which Enter opens in the S3 browser.
 * Enter pressed before the names have arrived opens the first match when they do. The line picked has a quick look
 * beside the results; under them, "Checked so far" and every service's commands.
 */

import { ChevronDown, ExternalLink, FlaskConical, RotateCw, Search, ShieldCheck, Upload } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api/client";
import type { Catalog, Resource, ResourceIndex, Service } from "../api/types";
import { accessOf } from "../lib/access";
import { readAgo } from "../lib/ago";
import { ownServices } from "../lib/bedrock";
import { kindOf } from "../lib/fileKinds";
import { fileFromUri } from "../lib/folder";
import { listPage } from "../lib/functionList";
import { functionPage, LAMBDA } from "../lib/pages";
import { type Pasted, readPasted, s3Place, withoutQuotes } from "../lib/pasted";
import { regionWords } from "../lib/regions";
import { nameParts, rankResources, searchHints } from "../lib/search";
import { chooseSearchService, indexes, keepIndex, openInNewTab, searchService } from "../state";
import { CheckedSoFar } from "./Attention";
import { ServiceIcon } from "./bits";
import { Icon } from "./Icon";
import { GHOST, LABEL, QUIET, RISE, SHEEN, SHINE, SPIN } from "./look";
import { Nothing, Trouble } from "./nim/Said";
import { openTarget, QuickLook } from "./QuickLook";
import { RegionTag } from "./RegionPicker";
import { FileIcon } from "./s3/FileIcon";
import { Puzzled, Scene } from "./scenes/Scene";
import { useTypedPlaceholder } from "./typing";
import { useArrival } from "./useArrival";
import { type S3Place, useS3Place } from "./useS3Place";
import { WatchHomeLine } from "./watch/WatchMarks";

const HIT = [
  "aa-hit tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:grid",
  "tw:grid-cols-[24px_minmax(0,max-content)_minmax(0,1fr)_auto] tw:items-center tw:gap-3 tw:min-h-12",
  "tw:box-border tw:py-2 tw:px-4.5 tw:border-t tw:border-t-line tw:cursor-default",
  "tw:[.aa-results-head_+_&]:border-t-0 tw:hover:bg-paper tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)] tw:[&_img]:w-6 tw:[&_img]:h-6",
  "tw:[&:is(html_*)_img]:rounded-[5px] tw:[@media(max-width:820px)]:grid-cols-[24px_minmax(0,1fr)]",
].join(" ");
const HIT_NAME = [
  "aa-hit-name tw:text-ink tw:[font:500_.92rem_var(--mono)] tw:no-underline tw:overflow-hidden",
  "tw:text-ellipsis tw:whitespace-nowrap tw:hover:text-accent",
  "tw:[:where(&)_mark]:[background:var(--code-found)] tw:[:where(&)_mark]:text-inherit",
  "tw:[:where(&)_mark]:rounded-[3px]",
].join(" ");
const HIT_WHAT = [
  "aa-hit-what tw:text-muted tw:text-[.82rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap",
  "tw:[@media(max-width:820px)]:hidden",
].join(" ");
const HIT_TAB = [
  "aa-hit-tab tw:invisible tw:inline-flex tw:items-center tw:gap-1.5",
  "tw:[.aa-hit:hover_&]:[visibility:visible] tw:[.aa-hit.aa-on_&]:[visibility:visible]",
  "tw:focus-visible:[visibility:visible] tw:[@media(max-width:820px)]:hidden",
].join(" ");
const MEMORY = [
  "aa-memory tw:[:where(&_code)_mark]:[background:var(--code-found)]",
  "tw:[:where(&_code)_mark]:text-inherit tw:[:where(&_code)_mark]:rounded-[3px] tw:flex tw:flex-col",
  "tw:gap-1 tw:py-3 tw:px-4.5 tw:border tw:border-dashed tw:border-line-2 tw:rounded-2xl tw:[&_a]:flex",
  "tw:[&_a]:items-center tw:[&_a]:gap-2.5 tw:[&_a]:text-ink tw:[&_a]:no-underline",
  "tw:[&_a]:text-[.88rem] tw:[&_a]:py-[3px] tw:[&_a]:px-0 tw:[&_a:hover_code]:text-accent",
  "tw:[&_img]:w-4.5 tw:[&_img]:h-4.5 tw:[&_img]:rounded-sm tw:[&_span]:text-muted",
].join(" ");
const CACHED = [
  "aa-cached tw:ml-1.5 tw:py-[1px] tw:px-2 tw:border tw:border-dashed tw:border-line-2 tw:rounded-full",
  "tw:[letter-spacing:0] tw:[text-transform:none] tw:font-medium",
].join(" ");
const HOME_TILES = [
  "aa-home-tiles tw:m-0 tw:p-0 tw:border-0 tw:min-w-0 tw:grid",
  "tw:grid-cols-[repeat(auto-fit,minmax(142px,1fr))] tw:gap-2.5",
].join(" ");
const HOME_TILE = [
  "aa-home-tile tw:flex tw:flex-col tw:items-start tw:gap-1.5 tw:pt-3 tw:px-3 tw:pb-[11px] tw:border",
  "tw:border-line tw:rounded-xl tw:bg-surface tw:text-left tw:cursor-pointer",
  "tw:[transition:border-color_.12s_ease,box-shadow_.12s_ease,background-color_.12s_ease]",
  "tw:hover:border-line-2 tw:hover:bg-paper tw:[&:is(html_*).aa-on]:border-accent",
  "tw:[&.aa-on]:[box-shadow:0_0_0_3px_var(--accent-soft)] tw:[&_img]:w-7 tw:[&_img]:h-7",
  "tw:[&_img]:rounded-md tw:[&_img]:mb-0.5 tw:motion-reduce:[transition:none]",
].join(" ");
const HOME_TILE_STATE = [
  "aa-home-tile-state tw:flex tw:items-center tw:gap-1.5 tw:min-w-0 tw:text-muted tw:text-[.76rem]",
  "tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap",
].join(" ");
const UNREAD = [
  "aa-unread tw:flex-none tw:w-[7px] tw:h-[7px] tw:box-border tw:rounded-[50%]",
  "tw:[border:1.5px_solid_var(--line-2)]",
].join(" ");
const RESULTS_HEAD = [
  "aa-results-head tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px] tw:py-3 tw:px-4.5 tw:border-b",
  "tw:border-b-line tw:text-[.88rem]",
].join(" ");
const RESULTS = [
  "aa-results tw:border tw:border-line tw:rounded-2xl tw:bg-surface tw:[box-shadow:var(--shadow)]",
  "tw:overflow-hidden",
].join(" ");
const RESULTS_NOTE = [
  "aa-results-note tw:flex tw:items-center tw:gap-2 tw:m-0 tw:py-3.5 tw:px-4.5 tw:text-muted",
  "tw:[&.aa-bad]:text-bad",
].join(" ");
const HIT_GHOST = [
  "aa-hit-ghost tw:[&]:grid-cols-[24px_180px_minmax(0,260px)] tw:[&_span]:h-3 tw:[&_span]:rounded-md",
  "tw:[&_span:first-child]:h-6",
].join(" ");
const HOME_CARD = "aa-home-card tw:py-4.5 tw:px-4 tw:border tw:border-line tw:rounded-2xl tw:bg-surface";
const BROWSE = [
  "aa-browse tw:[&_a]:flex tw:[&_a]:items-center tw:[&_a]:gap-2.5 tw:[&_a]:py-1.5 tw:[&_a]:px-2",
  "tw:[&:is(html_*)_a]:rounded-lg tw:[&_a]:text-ink tw:[&_a]:no-underline tw:[&_a]:text-[.9rem]",
  "tw:[&_a:hover]:bg-paper-2 tw:[&_img]:w-5 tw:[&_img]:h-5 tw:[&:is(html_*)_img]:rounded-sm",
].join(" ");
const SEARCHBOX = [
  "aa-searchbox tw:flex tw:items-center tw:gap-3 tw:min-h-16 tw:pt-2 tw:pr-3.5 tw:pb-2 tw:pl-2",
  "tw:border tw:border-line-2 tw:rounded-[18px] tw:bg-surface",
  "tw:[box-shadow:0_1px_2px_rgba(43,38,34,.05),0_14px_36px_-20px_rgba(80,50,20,.35),0_0_0_6px_var(--accent-soft)]",
  "tw:[transition:border-color_.15s_ease,box-shadow_.15s_ease] tw:focus-within:border-accent",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:py-2.5 tw:[&_input]:px-0 tw:[&_input]:border-0",
  "tw:[&_input]:[background:none] tw:[&_input]:text-ink tw:[&_input]:[font:1.15rem_var(--sans)]",
  "tw:[&:is(html_*)_input]:[outline:none] tw:[&_input::placeholder]:text-muted",
  "tw:[&_input::placeholder]:opacity-85 tw:[&_:focus-visible]:[outline:none]",
  "tw:[&_input::-webkit-search-cancel-button]:[filter:grayscale(1)]",
  "tw:[&_input::-webkit-search-cancel-button]:opacity-50 tw:motion-reduce:[transition:none]",
].join(" ");
const PICKER = [
  "aa-picker tw:relative tw:flex-none tw:flex tw:items-center tw:gap-2 tw:h-11.5 tw:pt-0 tw:pr-2.5",
  "tw:pb-0 tw:pl-3 tw:rounded-xl tw:bg-paper-2 tw:text-ink tw:font-semibold tw:text-[.95rem]",
  "tw:cursor-pointer tw:hover:bg-accent-soft tw:[&_img]:w-5.5 tw:[&_img]:h-5.5",
  "tw:[&:is(html_*)_img]:rounded-[5px] tw:[&_select]:absolute tw:[&_select]:inset-0",
  "tw:[&_select]:w-full tw:[&_select]:h-full tw:[&_select]:opacity-0 tw:[&_select]:border-0",
  "tw:[&_select]:cursor-pointer tw:[&_select]:[font:inherit]",
  "tw:[&:has(select:focus-visible)]:[outline:2px_solid_var(--focus)]",
  "tw:[&:has(select:focus-visible)]:[outline-offset:2px]",
].join(" ");
const SEARCH_KEYS = [
  "aa-search-keys tw:flex-none tw:flex tw:items-center tw:gap-[5px] tw:text-muted tw:text-[.78rem]",
  "tw:whitespace-nowrap tw:[&_kbd]:py-[1px] tw:[&_kbd]:px-1.5 tw:[&_kbd]:[border-top-width:1px]",
  "tw:[&_kbd]:[border-top-style:solid] tw:[&_kbd]:border-t-line-2 tw:[&_kbd]:[border-right-width:1px]",
  "tw:[&_kbd]:[border-right-style:solid] tw:[&_kbd]:border-r-line-2",
  "tw:[&_kbd]:[border-bottom-style:solid] tw:[&_kbd]:border-b-line-2 tw:[&_kbd]:[border-left-width:1px]",
  "tw:[&_kbd]:[border-left-style:solid] tw:[&_kbd]:border-l-line-2 tw:[&_kbd]:[border-bottom-width:2px]",
  "tw:[&:is(html_*)_kbd]:rounded-[5px] tw:[&_kbd]:bg-surface tw:[&_kbd]:text-muted",
  "tw:[&_kbd]:[font:.74rem_var(--mono)] tw:[@media(max-width:820px)]:hidden",
].join(" ");
const HERO_PILL = [
  "aa-hero-pill tw:inline-flex tw:items-center tw:gap-1.5 tw:h-7 tw:py-0 tw:px-[11px] tw:border",
  "tw:border-line-2 tw:rounded-full tw:bg-surface tw:text-muted tw:text-[.8rem]",
].join(" ");
const HOME_TITLE = [
  "aa-home-title tw:mt-1.5 tw:mx-0 tw:mb-0 tw:text-[length:clamp(1.9rem,4vw,2.75rem)] tw:font-semibold",
  "tw:[letter-spacing:-.025em] tw:leading-[1.1]",
].join(" ");
const HERO_LEDE = [
  "aa-hero-lede tw:max-w-[38rem] tw:m-0 tw:text-muted tw:text-[1rem] tw:leading-[1.6]",
  "tw:[&_code]:py-[1px] tw:[&_code]:px-[5px] tw:[&:is(html_*)_code]:rounded-[5px]",
  "tw:[&_code]:bg-paper-2 tw:[&_code]:text-ink tw:[&_code]:[font:.88em_var(--mono)]",
].join(" ");
const HOME = [
  "aa-home tw:[:where(&)_code]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[:where(&)_button]:[font:inherit] tw:[:where(&)_button]:text-inherit tw:flex tw:flex-col",
  "tw:gap-4.5 tw:max-w-[1120px] tw:my-0 tw:mx-auto tw:pt-5 tw:px-0 tw:pb-14 tw:[&_kbd]:py-[1px]",
  "tw:[&_kbd]:px-1.5 tw:[&_kbd]:[border-top-width:1px] tw:[&_kbd]:[border-top-style:solid]",
  "tw:[&_kbd]:border-t-line-2 tw:[&_kbd]:[border-right-width:1px] tw:[&_kbd]:[border-right-style:solid]",
  "tw:[&_kbd]:border-r-line-2 tw:[&_kbd]:[border-bottom-style:solid] tw:[&_kbd]:border-b-line-2",
  "tw:[&_kbd]:[border-left-width:1px] tw:[&_kbd]:[border-left-style:solid] tw:[&_kbd]:border-l-line-2",
  "tw:[&_kbd]:[border-bottom-width:2px] tw:[&:is(html_*)_kbd]:rounded-[5px] tw:[&_kbd]:bg-surface",
  "tw:[&_kbd]:text-muted tw:[&_kbd]:[font:.74rem_var(--mono)] tw:[@media(max-width:820px)]:pt-5",
].join(" ");
const FOUND = [
  "aa-found tw:grid tw:grid-cols-[minmax(0,1fr)] tw:gap-3.5 tw:[align-items:start]",
  "tw:[&.aa-with-look]:grid-cols-[minmax(0,1fr)_minmax(0,340px)]",
  "tw:[@media(max-width:1100px)]:[&:is(html_*).aa-with-look]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const PLACE = [
  "tw:grid tw:grid-cols-[24px_minmax(0,1fr)] tw:items-center tw:gap-[2px_12px] tw:w-full tw:py-3 tw:px-4.5",
  "tw:border-0 tw:bg-surface tw:text-left tw:cursor-pointer tw:hover:bg-paper tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)] tw:[&_.aa-place-about]:col-start-2",
].join(" ");
const PLACE_NAME = "aa-place-name tw:text-ink tw:[font:500_.92rem_var(--mono)] tw:[overflow-wrap:anywhere]";
const HOME_MORE = [
  "aa-home-more tw:grid tw:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] tw:gap-4.5 tw:[align-items:start]",
  "tw:mt-4.5 tw:[@media(max-width:900px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");

/** The pick while the pasted S3 path's own line is the one picked, above the names found. */
const PLACE_PICKED = -1;
const FROM_MEMORY_EACH = 3;
const FROM_MEMORY_MOST = 6;
const PICKER_ICON = 18;

interface Reading {
  key: string;
  error: string;
}

function kindsOf(index: ResourceIndex): string {
  const kinds = [...new Set(index.resources.map((each) => each.kind))];
  return kinds.length ? kinds.map((kind) => `${kind}s`).join(" and ") : "things";
}

function plainKinds(index: ResourceIndex): string {
  const count = index.resources.length;
  const kinds = kindsOf(index);
  return `${count.toLocaleString()} ${count === 1 ? kinds.replace(/s$/, "") : kinds}`;
}

/** The name with the words typed highlighted. */
function Name({ name, query }: { name: string; query: string }) {
  return (
    <>
      {nameParts(name, query).map((part, place) =>
        part.isMatch ? <mark key={place}>{part.text}</mark> : <span key={place}>{part.text}</span>,
      )}
    </>
  );
}

interface HitProps {
  service: Service;
  resource: Resource;
  query: string;
  isPicked: boolean;
  /** Where it rises from among the lines taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
  onPick: () => void;
}

function Hit({ service, resource, query, isPicked, arrivingAt, onPick }: HitProps) {
  const target = openTarget(service.key, resource);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box's ↑ ↓ and Enter pick it from the keyboard
    // biome-ignore lint/a11y/noStaticElementInteractions: pointing picks the line; its link and button do the rest
    <div
      class={`${HIT}${isPicked ? " aa-on" : ""}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
      onClick={onPick}
    >
      <ServiceIcon service={service} />
      <a class={HIT_NAME} href={target}>
        <Name name={resource.name} query={query} />
      </a>
      <span class={HIT_WHAT}>{`${resource.kind} · ${resource.detail}`}</span>
      <button type="button" class={`${GHOST} ${HIT_TAB}`} onClick={() => openInNewTab(target)}>
        <Icon of={ExternalLink} />
        New tab
      </button>
    </div>
  );
}

/** The file or folder a pasted S3 path points at, above the buckets. */
function PlaceLine({ place, isPicked }: { place: S3Place; isPicked: boolean }) {
  return (
    <section class={`aa-place ${RESULTS}`} aria-label="The S3 path you pasted">
      <button type="button" class={`${PLACE}${isPicked ? " aa-on" : ""}`} onClick={place.open}>
        <FileIcon kind={place.kind === "folder" ? "folder" : kindOf(fileFromUri(place.uri))} size={PICKER_ICON} />
        <span class={PLACE_NAME}>{place.uri}</span>
        <span class="aa-place-about tw:text-muted tw:text-[.82rem]" role="status">
          {place.about}
        </span>
      </button>
    </section>
  );
}

interface MemoryHit {
  service: Service;
  resource: Resource;
  readAt: string;
}

function fromMemory(services: Service[], current: string, query: string): MemoryHit[] {
  if (!query.trim()) return [];
  const found: MemoryHit[] = [];
  for (const service of services) {
    const index = indexes.value.get(service.key);
    if (!index || service.key === current) continue;
    for (const resource of rankResources(index.resources, query, FROM_MEMORY_EACH)) {
      found.push({ service, resource, readAt: index.read_at });
    }
  }
  return found.slice(0, FROM_MEMORY_MOST);
}

function MemoryHits({ hits, query }: { hits: MemoryHit[]; query: string }) {
  if (!hits.length) return null;
  return (
    <section class={MEMORY} aria-label="Matches in services read earlier">
      <p class={LABEL}>
        Also matching, in services read earlier <span class={CACHED}>from memory · no new reads</span>
      </p>
      {hits.map((hit) => (
        <a
          key={`${hit.service.key}.${hit.resource.kind}.${hit.resource.name}`}
          href={openTarget(hit.service.key, hit.resource)}
        >
          <ServiceIcon service={hit.service} />
          <code>
            <Name name={hit.resource.name} query={query} />
          </code>
          <span>{`${hit.service.title} · ${hit.resource.kind} · read ${readAgo(hit.readAt)}`}</span>
        </a>
      ))}
    </section>
  );
}

function tileState(service: Service, reading: Reading | null): string {
  const index = indexes.value.get(service.key);
  if (index) return plainKinds(index);
  if (reading?.key === service.key && !reading.error) return "Reading…";
  return "Not read yet";
}

function ServiceTiles({
  services,
  current,
  reading,
}: {
  services: Service[];
  current: string;
  reading: Reading | null;
}) {
  return (
    <fieldset class={HOME_TILES} aria-label="Search in">
      {services.map((service) => {
        const isRead = indexes.value.has(service.key);
        const isCurrent = service.key === current;
        return (
          <button
            key={service.key}
            type="button"
            class={`${HOME_TILE}${isCurrent ? " aa-on" : ""}`}
            aria-pressed={isCurrent}
            title={isRead ? "Already read: searching it asks AWS nothing" : "A click reads its names, once"}
            onClick={() => chooseSearchService(service.key)}
          >
            <ServiceIcon service={service} />
            <span class="aa-home-tile-name tw:font-semibold tw:text-[.88rem] tw:leading-[1.3]">{service.title}</span>
            <span class={HOME_TILE_STATE}>
              <span
                class={isRead ? "aa-read tw:flex-none tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-ok" : UNREAD}
                aria-hidden="true"
              />
              {tileState(service, reading)}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

function ResultsHead({ service, index, onAgain }: { service: Service; index: ResourceIndex; onAgain: () => void }) {
  const source = index.from_memory ? "kept by the server" : `${index.seconds} s from AWS`;
  return (
    <div class={RESULTS_HEAD}>
      <span class="aa-results-count tw:font-semibold">{`${index.resources.length.toLocaleString()} ${kindsOf(index)} in ${service.title}`}</span>
      <span class={QUIET}>{`read ${readAgo(index.read_at)} · ${source}`}</span>
      <button type="button" class={GHOST} onClick={onAgain}>
        <Icon of={RotateCw} />
        Read again
      </button>
    </div>
  );
}

interface ResultsProps {
  service: Service;
  index: ResourceIndex | undefined;
  reading: Reading | null;
  hits: Resource[];
  picked: number;
  query: string;
  onPick: (index: number) => void;
  onAgain: () => void;
}

function Skeleton({ service }: { service: Service }) {
  return (
    <section class={RESULTS} aria-busy="true" aria-label={`Reading ${service.title}`}>
      <p class={RESULTS_NOTE}>
        <span class={SPIN} aria-hidden="true" />
        <span class={SHINE}>{`Reading ${service.title}'s names… only ${service.title} is read.`}</span>
      </p>
      {[1, 2, 3, 4].map((line) => (
        <div key={line} class={`${HIT} ${HIT_GHOST}`} aria-hidden="true">
          <span class={SHEEN} />
          <span class={SHEEN} />
          <span class={SHEEN} />
        </div>
      ))}
    </section>
  );
}

function Results({ service, index, reading, hits, picked, query, onPick, onAgain }: ResultsProps) {
  const isArriving = useArrival(Boolean(index));
  if (reading?.key === service.key && reading.error) {
    return (
      <section class={RESULTS}>
        <Trouble>{reading.error}</Trouble>
      </section>
    );
  }
  if (!index) return <Skeleton service={service} />;
  return (
    <section class={RESULTS} aria-label={`Results in ${service.title}`}>
      <ResultsHead service={service} index={index} onAgain={onAgain} />
      {hits.map((resource, position) => (
        <Hit
          key={`${resource.kind}.${resource.name}`}
          service={service}
          resource={resource}
          query={query}
          isPicked={position === picked}
          arrivingAt={isArriving ? position : null}
          onPick={() => onPick(position)}
        />
      ))}
      {hits.length ? null : query ? (
        <Puzzled service={service.key}>
          <p class={RESULTS_NOTE}>{`Nothing in ${service.title} matches “${query}”.`}</p>
        </Puzzled>
      ) : (
        <Nothing>
          <p class={RESULTS_NOTE}>Nothing here.</p>
        </Nothing>
      )}
    </section>
  );
}

function Commands({ services }: { services: Service[] }) {
  return (
    <section class={`${HOME_CARD} ${BROWSE}`} aria-label="Every command, by service">
      <p class={LABEL}>Every command, by service</p>
      <div class="aa-browse-grid tw:grid tw:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] tw:gap-[2px_8px]">
        {ownServices(services).map((service) => (
          <a key={service.key} href={`#/${service.key}`}>
            <ServiceIcon service={service} />
            {service.title}
          </a>
        ))}
      </div>
    </section>
  );
}

function useIndex(key: string) {
  const [reading, setReading] = useState<Reading | null>(null);

  const read = async (refresh: boolean) => {
    setReading({ key, error: "" });
    try {
      keepIndex(await api<ResourceIndex>(`api/resources/${encodeURIComponent(key)}${refresh ? "?refresh=true" : ""}`));
      setReading(null);
    } catch (error) {
      setReading({ key, error: error instanceof Error ? error.message : String(error) });
    }
  };

  useEffect(() => {
    if (key && !indexes.value.has(key)) read(false);
  }, [key]);

  return { reading, readAgain: () => read(true) };
}

interface SearchBoxProps {
  services: Service[];
  service: Service;
  query: string;
  onType: (text: string) => void;
  onKey: (event: KeyboardEvent) => void;
}

function SearchBox({ services, service, query, onType, onKey }: SearchBoxProps) {
  const index = indexes.value.get(service.key);
  const what = index ? `${plainKinds(index)}` : service.title;
  const placeholder = useTypedPlaceholder(searchHints(service.key, what), query !== "");
  return (
    <div class={SEARCHBOX}>
      <label class={PICKER} title="The service to search">
        <ServiceIcon service={service} />
        <span class="aa-picker-name tw:[@media(max-width:820px)]:hidden">{service.title}</span>
        <Icon of={ChevronDown} size={PICKER_ICON} />
        <select
          aria-label="Service to search"
          value={service.key}
          onChange={(event) => chooseSearchService(event.currentTarget.value)}
        >
          {services.map((each) => (
            <option key={each.key} value={each.key}>
              {each.title}
            </option>
          ))}
        </select>
      </label>
      <Icon of={Search} size={PICKER_ICON} />
      <input
        id="search"
        type="search"
        aria-label={`Search ${service.title}`}
        placeholder={placeholder}
        autocomplete="off"
        spellcheck={false}
        value={query}
        onInput={(event) => onType(event.currentTarget.value)}
        onKeyDown={onKey}
      />
      <span class={SEARCH_KEYS} aria-hidden="true">
        <kbd>↑</kbd>
        <kbd>↓</kbd> pick <kbd>Enter</kbd> open
      </span>
    </div>
  );
}

function accessIcon(uploads: boolean, isDemo: boolean) {
  if (isDemo) return FlaskConical;
  return uploads ? Upload : ShieldCheck;
}

interface HeroProps {
  region: string;
  uploads: boolean;
  isDemo: boolean;
  service: string;
  isReading: boolean;
}

function Hero({ region, uploads, isDemo, service, isReading }: HeroProps) {
  const access = accessOf(uploads, isDemo);
  return (
    <header class="aa-hero tw:flex tw:flex-col tw:items-center tw:gap-2.5 tw:text-center tw:mb-2">
      <Scene key={service} service={service} isWorking={isReading} />
      <p class="aa-hero-pills tw:flex tw:flex-wrap tw:justify-center tw:gap-2 tw:m-0">
        <span class={`${HERO_PILL} aa-access`} title={access.about}>
          <Icon of={accessIcon(uploads, isDemo)} />
          {access.label}
        </span>
        <span class={HERO_PILL}>
          <RegionTag code={region} />
        </span>
      </p>
      <h1 class={HOME_TITLE}>Find anything in your account</h1>
      <p class={HERO_LEDE}>
        Search one service at a time: only the one you pick is read. Paste an <code>s3://</code> path, an ARN or a
        console link and it picks the service for you.
      </p>
    </header>
  );
}

/** Where Lambda shows what a pasted address of another region points at: an ARN's function, else that region's list. */
function lambdaElsewhere(address: string, pasted: Pasted): { label: string; href: string } {
  const arn = withoutQuotes(address);
  return arn.startsWith("arn:")
    ? { label: `Open ${pasted.name} there`, href: functionPage(arn) }
    : { label: "Open that region's functions", href: listPage(pasted.region) };
}

/** Said when the address pasted is in another region than the one the names were read from. */
function ElsewhereNote({ address, service, region }: { address: string; service: string; region: string }) {
  const pasted = readPasted(address);
  if (!pasted?.region || pasted.service !== service || !region || pasted.region === region) return null;
  const link = service === LAMBDA ? lambdaElsewhere(address, pasted) : null;
  return (
    <p class={`aa-elsewhere ${RESULTS_NOTE}`} role="status">
      <span>{`What you pasted is in ${regionWords(pasted.region)}; these names are from ${regionWords(region)}.`}</span>
      {link ? (
        <a class="tw:text-accent" href={link.href}>
          {link.label}
        </a>
      ) : (
        <span>{`To search there, start aws-analyzer serve with --region ${pasted.region}.`}</span>
      )}
    </p>
  );
}

export function Home({ loaded }: { loaded: Catalog }) {
  const searchable = loaded.services.filter((service) => service.searchable);
  const service = searchable.find((each) => each.key === searchService.value) ?? searchable[0];
  const key = service?.key ?? "";
  const [query, setQuery] = useState("");
  const [address, setAddress] = useState("");
  const [pick, setPicked] = useState(0);
  const [enterWaiting, setEnterWaiting] = useState(false);
  const { reading, readAgain } = useIndex(key);
  const index = indexes.value.get(key);
  const hits = index ? rankResources(index.resources, query) : [];
  const place = useS3Place(key === "s3" ? address : "", (route) => {
    location.hash = route;
  });
  const picked = place.uri ? pick : Math.max(0, pick);
  const isS3Address = readPasted(address)?.service === "s3";

  useEffect(() => {
    if (!enterWaiting || !index) return;
    setEnterWaiting(false);
    if (hits[0]) location.hash = openTarget(key, hits[0]);
  }, [enterWaiting, index]);

  if (!service) return <p class="aa-loading tw:text-muted tw:p-6">No service can be searched yet.</p>;

  const typed = (text: string) => {
    const pasted = readPasted(text);
    const isAddress = Boolean(pasted?.name) && searchable.some((each) => each.key === pasted?.service);
    if (pasted && isAddress) chooseSearchService(pasted.service);
    setQuery(pasted && isAddress ? pasted.name : text);
    setAddress(isAddress ? text : "");
    setPicked(isAddress && s3Place(text) ? PLACE_PICKED : 0);
    setEnterWaiting(false);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setPicked(Math.max(place.uri ? PLACE_PICKED : 0, Math.min(hits.length - 1, picked + step)));
    } else if (event.key === "Enter" && picked === PLACE_PICKED) {
      place.open();
    } else if (event.key === "Enter" && hits[picked]) {
      location.hash = openTarget(key, hits[picked]);
    } else if (event.key === "Enter" && !index) {
      setEnterWaiting(true);
    }
  };

  return (
    <div class={HOME}>
      <WatchHomeLine />
      <Hero
        region={loaded.region}
        uploads={loaded.uploads}
        isDemo={loaded.demo}
        service={key}
        isReading={Boolean(reading && !reading.error)}
      />
      <SearchBox
        services={searchable}
        service={service}
        query={isS3Address ? address : query}
        onType={typed}
        onKey={keys}
      />
      <ElsewhereNote address={address} service={key} region={loaded.region} />
      {place.uri ? <PlaceLine place={place} isPicked={picked === PLACE_PICKED} /> : null}
      <ServiceTiles services={searchable} current={key} reading={reading} />
      <div class={`${FOUND}${index && hits[picked] ? " aa-with-look" : ""}`}>
        <Results
          service={service}
          index={index}
          reading={reading}
          hits={hits}
          picked={picked}
          query={query}
          onPick={setPicked}
          onAgain={readAgain}
        />
        <QuickLook service={service} resource={index ? hits[picked] : undefined} />
      </div>
      <MemoryHits hits={fromMemory(searchable, key, query)} query={query} />
      <div class={HOME_MORE}>
        <section class={HOME_CARD}>
          <CheckedSoFar services={loaded.services} />
        </section>
        <Commands services={loaded.services} />
      </div>
    </div>
  );
}
