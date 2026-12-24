/**
 * What the Lines tab searches for: the words (sent on Enter), errors only, the time to read, Live, and where: a kind of
 * log group, or the ones named, each with a way out. Everything it changes goes into the address.
 */

import { Radio, Route, Search, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { KindCount } from "../../api/logs";
import { GROUPS_TAB, type LogsSearch, lineTime, toggleGroup } from "../../lib/logsPage";
import { idRequestPage, requestIdOf } from "../../lib/logsTrace";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { FL_SEARCH } from "../listLook";
import { CHIP, RUN } from "../look";
import { TimePicker } from "../TimePicker";

const HINT = 'Words, "a phrase", -word to leave out, a OR b, status:504, duration>1000';

interface SearchBarProps {
  search: LogsSearch;
  kinds: KindCount[];
  labels: Map<string, string>;
  isReading: boolean;
  isLive: boolean;
  onSearch: (search: LogsSearch) => void;
  onLive: () => void;
}

function Chip(props: { isOn: boolean; onClick: () => void; children: preact.ComponentChildren }) {
  return (
    <button
      type="button"
      class={`${CHIP}${props.isOn ? " aa-on" : ""}`}
      aria-pressed={props.isOn}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

function Places({ search, kinds, labels, onSearch }: Pick<SearchBarProps, "search" | "kinds" | "labels" | "onSearch">) {
  if (search.groups.length) {
    return (
      <>
        {search.groups.map((name) => (
          <button
            key={name}
            type="button"
            class={CHIP}
            title={`Leave out ${name}`}
            onClick={() => onSearch({ ...search, groups: toggleGroup(search.groups, name) })}
          >
            {labels.get(name) ?? name}
            <Icon of={X} />
          </button>
        ))}
        <a href={routeFor("cloudwatch_logs", GROUPS_TAB)}>Pick others</a>
      </>
    );
  }
  return (
    <>
      <Chip isOn={!search.kind} onClick={() => onSearch({ ...search, kind: "" })}>
        Everywhere
      </Chip>
      {kinds.map((kind) => (
        <Chip
          key={kind.key}
          isOn={search.kind === kind.key}
          onClick={() => onSearch({ ...search, kind: search.kind === kind.key ? "" : kind.key })}
        >
          {kind.label}
        </Chip>
      ))}
      <a class="tw:text-[.85rem]" href={routeFor("cloudwatch_logs", GROUPS_TAB)}>
        Pick log groups
      </a>
    </>
  );
}

export function SearchBar(props: SearchBarProps) {
  const { search, kinds, labels, isReading, isLive, onSearch, onLive } = props;
  const [words, setWords] = useState(search.words);
  useEffect(() => setWords(search.words), [search.words]);
  const endsNow = search.window.kind === "recent" && !search.zoom;
  const request = requestIdOf(words);
  return (
    <div class="aa-lg-search tw:flex tw:flex-col tw:gap-2.5">
      <form
        class={FL_SEARCH}
        aria-label="Search the logs"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch({ ...search, words });
        }}
      >
        <input
          type="search"
          value={words}
          placeholder={HINT}
          aria-label="Search the lines"
          title={HINT}
          onInput={(event) => setWords(event.currentTarget.value)}
        />
        <button type="submit" class={RUN} disabled={isReading}>
          <Icon of={Search} />
          Search
        </button>
        <TimePicker
          id="aa-lg-time"
          value={search.window}
          onPick={(window) => onSearch({ ...search, window, zoom: null })}
          disabled={isReading}
        />
        <button
          type="button"
          class={`${CHIP}${isLive ? " aa-on" : ""}`}
          aria-pressed={isLive}
          disabled={!endsNow && !isLive}
          title={
            endsNow ? "Follow new lines as they're written" : "Live follows new lines: pick a time that runs up to now"
          }
          onClick={onLive}
        >
          <Icon of={Radio} />
          Live
        </button>
      </form>
      {request ? (
        <a
          class="aa-lg-follow tw:inline-flex tw:items-center tw:gap-1.5 tw:self-start tw:text-[.88rem]"
          href={idRequestPage(request)}
        >
          <Icon of={Route} /> That's an ID: follow it through every service, step by step
        </a>
      ) : null}
      <div class="aa-lg-places tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        {search.zoom ? (
          <button
            type="button"
            class={`${CHIP} aa-on aa-lg-zoom`}
            title="Back to the whole time"
            onClick={() => onSearch({ ...search, zoom: null })}
          >
            {`${lineTime(search.zoom.start, new Date())} to ${lineTime(search.zoom.end, new Date())}`}
            <Icon of={X} />
          </button>
        ) : null}
        <Chip isOn={search.errorsOnly} onClick={() => onSearch({ ...search, errorsOnly: !search.errorsOnly })}>
          Errors only
        </Chip>
        <span class="tw:w-px tw:h-5 tw:bg-line-2" aria-hidden="true" />
        <Places search={search} kinds={kinds} labels={labels} onSearch={onSearch} />
      </div>
    </div>
  );
}
