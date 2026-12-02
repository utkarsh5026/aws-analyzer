/**
 * The home page: search one service at a time. The service picked is the only one read (its listing call, through
 * GET /api/resources); services read before search instantly and their matches show "from memory"; the others are
 * tiles that say so, so reading one is a click. A pasted s3:// path, ARN or console link picks its service by itself.
 * Enter pressed before the names have arrived opens the first match when they do. The line picked has a quick look
 * beside the results; under them, "Checked so far" and every service's commands.
 */

import { ChevronDown, ExternalLink, RotateCw, Search, ShieldCheck } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api/client";
import type { Catalog, Resource, ResourceIndex, Service } from "../api/types";
import { readAgo } from "../lib/ago";
import { nameParts, rankResources, readPasted } from "../lib/search";
import { chooseSearchService, indexes, keepIndex, openInNewTab, searchService } from "../state";
import { CheckedSoFar } from "./Attention";
import { ServiceIcon } from "./bits";
import { Icon } from "./Icon";
import { openTarget, QuickLook } from "./QuickLook";
import { RegionTag } from "./RegionPicker";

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
  onPick: () => void;
}

function Hit({ service, resource, query, isPicked, onPick }: HitProps) {
  const target = openTarget(service.key, resource);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box's ↑ ↓ and Enter pick it from the keyboard
    // biome-ignore lint/a11y/noStaticElementInteractions: pointing picks the line; its link and button do the rest
    <div class={`aa-hit${isPicked ? " aa-on" : ""}`} onClick={onPick}>
      <ServiceIcon service={service} />
      <a class="aa-hit-name" href={target}>
        <Name name={resource.name} query={query} />
      </a>
      <span class="aa-hit-what">{`${resource.kind} · ${resource.detail}`}</span>
      <button type="button" class="aa-ghost aa-hit-tab" onClick={() => openInNewTab(target)}>
        <Icon of={ExternalLink} />
        New tab
      </button>
    </div>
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
    <section class="aa-memory" aria-label="Matches in services read earlier">
      <p class="aa-label">
        Also matching, in services read earlier <span class="aa-cached">from memory · no new reads</span>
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
    <fieldset class="aa-home-tiles" aria-label="Search in">
      {services.map((service) => {
        const isRead = indexes.value.has(service.key);
        const isCurrent = service.key === current;
        return (
          <button
            key={service.key}
            type="button"
            class={`aa-home-tile${isCurrent ? " aa-on" : ""}`}
            aria-pressed={isCurrent}
            title={isRead ? "Already read: searching it asks AWS nothing" : "A click reads its names, once"}
            onClick={() => chooseSearchService(service.key)}
          >
            <ServiceIcon service={service} />
            <span class="aa-home-tile-name">{service.title}</span>
            <span class="aa-home-tile-state">
              <span class={isRead ? "aa-read" : "aa-unread"} aria-hidden="true" />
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
    <div class="aa-results-head">
      <span class="aa-results-count">{`${index.resources.length.toLocaleString()} ${kindsOf(index)} in ${service.title}`}</span>
      <span class="aa-quiet">{`read ${readAgo(index.read_at)} · ${source}`}</span>
      <button type="button" class="aa-ghost" onClick={onAgain}>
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
    <section class="aa-results" aria-busy="true" aria-label={`Reading ${service.title}`}>
      <p class="aa-results-note">
        <span class="aa-spin" aria-hidden="true" />
        {`Reading ${service.title}'s names… only ${service.title} is read.`}
      </p>
      {[1, 2, 3, 4].map((line) => (
        <div key={line} class="aa-hit aa-hit-ghost" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ))}
    </section>
  );
}

function Results({ service, index, reading, hits, picked, query, onPick, onAgain }: ResultsProps) {
  if (reading?.key === service.key && reading.error) {
    return <p class="aa-results aa-results-note aa-bad">{reading.error}</p>;
  }
  if (!index) return <Skeleton service={service} />;
  return (
    <section class="aa-results" aria-label={`Results in ${service.title}`}>
      <ResultsHead service={service} index={index} onAgain={onAgain} />
      {hits.map((resource, position) => (
        <Hit
          key={`${resource.kind}.${resource.name}`}
          service={service}
          resource={resource}
          query={query}
          isPicked={position === picked}
          onPick={() => onPick(position)}
        />
      ))}
      {hits.length ? null : (
        <p class="aa-results-note">{query ? `Nothing in ${service.title} matches “${query}”.` : "Nothing here."}</p>
      )}
    </section>
  );
}

function Commands({ services }: { services: Service[] }) {
  return (
    <section class="aa-home-card aa-browse" aria-label="Every command, by service">
      <p class="aa-label">Every command, by service</p>
      <div class="aa-browse-grid">
        {services.map((service) => (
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
  return (
    <div class="aa-searchbox">
      <label class="aa-picker" title="The service to search">
        <ServiceIcon service={service} />
        <span class="aa-picker-name">{service.title}</span>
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
        placeholder={`Search ${what} by name, or paste an ARN or link…`}
        autocomplete="off"
        spellcheck={false}
        value={query}
        onInput={(event) => onType(event.currentTarget.value)}
        onKeyDown={onKey}
      />
      <span class="aa-search-keys" aria-hidden="true">
        <kbd>↑</kbd>
        <kbd>↓</kbd> pick <kbd>Enter</kbd> open
      </span>
    </div>
  );
}

function Hero({ region }: { region: string }) {
  return (
    <header class="aa-hero">
      <p class="aa-hero-pills">
        <span class="aa-hero-pill">
          <Icon of={ShieldCheck} />
          Read-only
        </span>
        <span class="aa-hero-pill">{region ? <RegionTag code={region} /> : "boto3's default region"}</span>
      </p>
      <h1 class="aa-home-title">Find anything in your account</h1>
      <p class="aa-hero-lede">
        Search one service at a time: only the one you pick is read. Paste an <code>s3://</code> path, an ARN or a
        console link and it picks the service for you.
      </p>
    </header>
  );
}

export function Home({ loaded }: { loaded: Catalog }) {
  const searchable = loaded.services.filter((service) => service.searchable);
  const service = searchable.find((each) => each.key === searchService.value) ?? searchable[0];
  const key = service?.key ?? "";
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  const [enterWaiting, setEnterWaiting] = useState(false);
  const { reading, readAgain } = useIndex(key);
  const index = indexes.value.get(key);
  const hits = index ? rankResources(index.resources, query) : [];

  useEffect(() => {
    if (!enterWaiting || !index) return;
    setEnterWaiting(false);
    if (hits[0]) location.hash = openTarget(key, hits[0]);
  }, [enterWaiting, index]);

  if (!service) return <p class="aa-loading">No service can be searched yet.</p>;

  const typed = (text: string) => {
    const pasted = readPasted(text);
    if (pasted && searchable.some((each) => each.key === pasted.service)) {
      chooseSearchService(pasted.service);
      setQuery(pasted.name);
    } else {
      setQuery(text);
    }
    setPicked(0);
    setEnterWaiting(false);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setPicked(Math.max(0, Math.min(hits.length - 1, picked + step)));
    } else if (event.key === "Enter" && hits[picked]) {
      location.hash = openTarget(key, hits[picked]);
    } else if (event.key === "Enter" && !index) {
      setEnterWaiting(true);
    }
  };

  return (
    <div class="aa-home">
      <Hero region={loaded.region} />
      <SearchBox services={searchable} service={service} query={query} onType={typed} onKey={keys} />
      <ServiceTiles services={searchable} current={key} reading={reading} />
      <div class={`aa-found${index && hits[picked] ? " aa-with-look" : ""}`}>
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
      <div class="aa-home-more">
        <section class="aa-home-card">
          <CheckedSoFar services={loaded.services} />
        </section>
        <Commands services={loaded.services} />
      </div>
    </div>
  );
}
