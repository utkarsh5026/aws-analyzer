/**
 * The Overview's box for a query in plain words: what's typed, or one of the requests worked out from the table's keys,
 * opens the Query tab, which asks it there. Fields to pick and a query that doesn't work go to the tab's other sides.
 */

import { ArrowUp, Bug, ListFilter } from "lucide-preact";
import { useState } from "preact/hooks";
import type { TablePage } from "../../api/dynamodb";
import { CHECK_MODE, FIELDS_MODE, startersFor, writerRoute } from "../../lib/queryWriter";
import { Icon } from "../Icon";
import { CHIP, OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { SEND } from "./WriterBox";
import { leaveRequest, wordsRequest } from "./writerRequest";

const STARTERS_HERE = 3;
const FIELD = [
  "aa-qw-field tw:flex tw:items-center tw:gap-2 tw:py-1.5 tw:pr-1.5 tw:pl-3.5 tw:border tw:border-line-2 tw:rounded-xl",
  "tw:bg-page tw:focus-within:border-accent",
].join(" ");
const INPUT = [
  "tw:flex-1 tw:min-w-0 tw:border-0 tw:bg-transparent tw:text-ink tw:text-[.95rem] tw:[font-family:inherit]",
  "tw:focus:[outline:none] tw:placeholder:text-muted",
].join(" ");
const LINK = "tw:inline-flex tw:items-center tw:gap-1.5 tw:text-[.84rem] tw:font-medium";

export function AskForQuery({ page }: { page: TablePage }) {
  const { name } = page.table;
  const [words, setWords] = useState("");
  const open = (asked: string) => {
    leaveRequest(name, wordsRequest(name, asked));
    location.hash = writerRoute(name);
  };
  const submit = (event: Event) => {
    event.preventDefault();
    if (words.trim()) open(words.trim());
  };
  return (
    <section class={`${OV_PANEL} aa-qw-ask ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Ask for a query">
      <div class={OV_PANEL_HEAD}>
        <h2>Say what you want, get the query</h2>
        <span>an agent reads the table's structure, then writes and tries it</span>
      </div>
      <form class="tw:flex tw:flex-col tw:gap-2.5" onSubmit={submit}>
        <div class={FIELD}>
          <input
            class={INPUT}
            aria-label="What you want from the table"
            placeholder="In your own words, as complicated as you like"
            value={words}
            onInput={(event) => setWords(event.currentTarget.value)}
          />
          <button type="submit" class={SEND} aria-label="Write the query" disabled={!words.trim()}>
            <Icon of={ArrowUp} alone size={17} />
          </button>
        </div>
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-1.5">
          {startersFor(page)
            .slice(0, STARTERS_HERE)
            .map((starter) => (
              <button
                key={starter}
                type="button"
                class={`${CHIP} tw:[&:is(html_*)]:[font-family:inherit]`}
                onClick={() => open(starter)}
              >
                {starter}
              </button>
            ))}
          <span class="tw:ml-auto tw:flex tw:gap-4">
            <a class={`aa-qw-pick ${LINK}`} href={writerRoute(name, FIELDS_MODE)}>
              <Icon of={ListFilter} size={14} />
              Pick fields instead
            </a>
            <a class={`aa-qw-check ${LINK}`} href={writerRoute(name, CHECK_MODE)}>
              <Icon of={Bug} size={14} />
              Check a query of mine
            </a>
          </span>
        </div>
      </form>
    </section>
  );
}
