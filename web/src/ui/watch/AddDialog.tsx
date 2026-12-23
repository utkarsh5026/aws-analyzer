/**
 * "Watch something": every name of every service that can be watched, searched together. A click watches one at once
 * and the list stays open for the next; a click on one that's watched stops it. Names already read aren't read again.
 */

import { Check, Plus, Search, X } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { Resource, ResourceIndex } from "../../api/types";
import type { WatchedKind } from "../../api/watch";
import { readPasted } from "../../lib/pasted";
import { rankResources } from "../../lib/search";
import { catalog, indexes, keepIndex } from "../../state";
import { unwatch, wall, watchedAs, watchThing } from "../../watch";
import { Icon } from "../Icon";
import { GHOST, QUIET, SPIN } from "../look";

const DIALOG = [
  "aa-watch-add tw:w-[min(620px,92vw)] tw:mt-[10vh] tw:mx-auto tw:mb-auto tw:p-0 tw:border tw:border-line-2",
  "tw:rounded-xl tw:bg-surface tw:text-ink tw:[box-shadow:0_20px_60px_rgba(0,0,0,.25)]",
  "tw:backdrop:bg-[rgba(43,38,34,.32)]",
].join(" ");
const BOX = [
  "aa-watch-search tw:flex tw:items-center tw:gap-2.5 tw:py-2.5 tw:px-4 tw:border-b tw:border-b-line",
  "tw:text-muted tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0 tw:[&_input]:bg-transparent",
  "tw:[&_input]:text-ink tw:[&_input]:[font:1rem_var(--sans)] tw:[&_input:is(html_*)]:[outline:none]",
].join(" ");
const LIST = "aa-watch-names tw:m-0 tw:p-1.5 tw:list-none tw:max-h-[56vh] tw:overflow-y-auto";
const LINE = [
  "aa-watch-name tw:grid tw:grid-cols-[22px_minmax(0,1fr)_auto] tw:items-center tw:gap-2.5 tw:w-full tw:py-2 tw:px-2.5",
  "tw:border-0 tw:rounded-lg tw:bg-transparent tw:text-ink tw:text-left tw:cursor-pointer tw:hover:bg-accent-soft",
  "tw:focus-visible:bg-accent-soft tw:disabled:opacity-60 tw:[&_code]:[font:600_.88rem_var(--mono)] tw:[&_code]:[font-variant-ligatures:none]",
  "tw:[&_small]:block tw:[&_small]:text-muted tw:[&_small]:text-[.78rem] tw:[&_small]:overflow-hidden",
  "tw:[&_small]:text-ellipsis tw:[&_small]:whitespace-nowrap",
].join(" ");
const MARK = [
  "aa-watch-mark tw:inline-flex tw:items-center tw:text-[.8rem] tw:text-muted tw:[.aa-on_&]:text-ok",
  "tw:[.aa-on_&]:font-semibold",
].join(" ");

interface Names {
  reading: boolean;
  problems: string[];
}

/** Reads the names of every service that can be watched and hasn't been read yet, side by side. */
function useNames(kinds: WatchedKind[]): Names {
  const [names, setNames] = useState<Names>({ reading: true, problems: [] });
  useEffect(() => {
    const missing = [...new Set(kinds.map((kind) => kind.service))].filter((key) => !indexes.value.has(key));
    const read = async (key: string) => {
      try {
        keepIndex(await api<ResourceIndex>(`api/resources/${key}`));
        return "";
      } catch (problem) {
        const title = catalog.value?.services.find((each) => each.key === key)?.title ?? key;
        return `${title}: ${problem instanceof Error ? problem.message : String(problem)}`;
      }
    };
    Promise.all(missing.map(read)).then((said) => setNames({ reading: false, problems: said.filter(Boolean) }));
  }, []);
  return names;
}

/** 'Lambda function · python3.12 · 128 MB': what it is, then what its list said about it. */
function describe(kind: WatchedKind, resource: Resource): string {
  return resource.detail && resource.detail !== kind.title ? `${kind.title} · ${resource.detail}` : kind.title;
}

function NameLine({ resource, kind }: { resource: Resource; kind: WatchedKind }) {
  const [isSending, setSending] = useState(false);
  const thing = { kind: kind.kind, name: resource.arguments.name ?? resource.name };
  const tile = watchedAs(thing);
  const service = catalog.value?.services.find((each) => each.key === kind.service);
  const toggle = async () => {
    setSending(true);
    await (tile ? unwatch(tile.id) : watchThing(thing));
    setSending(false);
  };
  return (
    <li>
      <button
        type="button"
        class={`${LINE}${tile ? " aa-on" : ""}`}
        aria-pressed={Boolean(tile)}
        disabled={isSending}
        onClick={toggle}
      >
        {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={20} height={20} /> : <span />}
        <span class="tw:min-w-0">
          <code>{resource.name}</code>
          <small>{describe(kind, resource)}</small>
        </span>
        <span class={MARK}>
          <Icon of={tile ? Check : Plus} />
          {tile ? "Watching" : "Watch"}
        </span>
      </button>
    </li>
  );
}

/** The names that match, of the kinds that can be watched; a pasted ARN or console link finds what it points at. */
function matching(kinds: WatchedKind[], query: string): { resource: Resource; kind: WatchedKind }[] {
  const pasted = readPasted(query);
  const byKind = new Map(kinds.map((kind) => [`${kind.service} ${kind.kind}`, kind]));
  const known = new Map<Resource, WatchedKind>();
  for (const service of new Set(kinds.map((kind) => kind.service))) {
    if (pasted && pasted.service !== service) continue;
    for (const resource of indexes.value.get(service)?.resources ?? []) {
      const kind = byKind.get(`${service} ${resource.kind}`);
      if (kind) known.set(resource, kind);
    }
  }
  const found = rankResources([...known.keys()], pasted?.name || query);
  return found.flatMap((resource) => {
    const kind = known.get(resource);
    return kind ? [{ resource, kind }] : [];
  });
}

/** The dialog, open for as long as it's drawn; `onClose` when Esc, ✕ or a click outside closes it. */
export function AddDialog({ onClose }: { onClose: () => void }) {
  const kinds = wall.value?.kinds ?? [];
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const { reading, problems } = useNames(kinds);
  const found = matching(kinds, query);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc is the keyboard's way to close it
    <dialog
      ref={dialog}
      class={DIALOG}
      aria-label="Watch something"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
    >
      <div class={BOX}>
        <Icon of={Search} alone />
        <input
          type="text"
          aria-label="Search names to watch"
          placeholder="Find something to watch by name…"
          autocomplete="off"
          spellcheck={false}
          value={query}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        {reading ? <span class={SPIN} /> : null}
        <button type="button" class={GHOST} aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon of={X} alone />
        </button>
      </div>
      {problems.map((problem) => (
        <p key={problem} class="aa-watch-problem tw:m-0 tw:py-2 tw:px-4 tw:text-bad tw:text-[.85rem]">
          {problem}
        </p>
      ))}
      <ul class={LIST}>
        {found.map(({ resource, kind }) => (
          <NameLine key={`${kind.kind} ${resource.arguments.name ?? resource.name}`} resource={resource} kind={kind} />
        ))}
      </ul>
      {found.length ? null : (
        <p class={`${QUIET} tw:m-0 tw:pt-1 tw:px-4 tw:pb-5`}>
          {reading ? "Reading the names…" : query ? `Nothing named “${query}”` : "Nothing here can be watched yet"}
        </p>
      )}
    </dialog>
  );
}
