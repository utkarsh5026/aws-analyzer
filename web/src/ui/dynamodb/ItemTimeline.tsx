/**
 * Items that are a log's lines, as a timeline: each run's keys said once above it, its lines grouped by the step that
 * wrote them, and in each line how long after the start it came, its level and its message. A click opens a line in
 * place, on the rest of its message and what else the item holds.
 */

import { ChevronRight } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import type { ItemRow } from "../../api/dynamodb";
import { shortIds } from "../../lib/itemKey";
import { type LogGroup, type LogLine, type LogRun, type LogShape, logRuns, timeWords } from "../../lib/itemLog";
import type { Among } from "../../lib/itemsShown";
import { own } from "../../lib/payload/types";
import { counted } from "../../lib/payload/words";
import { Icon } from "../Icon";
import { LevelBadge } from "../LogLook";
import { GHOST } from "../look";
import { CopyLater } from "../payload/PayloadBox";
import { Marked } from "../payload/Value";
import { WithFiles } from "./ItemAttributes";
import type { ShownItem } from "./ItemsGrid";

const FIELDS_MOST = 12;
const EMPTY = '""';
const LINE = [
  "aa-ddb-row tw:grid tw:grid-cols-[78px_74px_minmax(0,1fr)_16px] tw:gap-3 tw:items-baseline tw:w-full tw:py-1 tw:px-3",
  "tw:border-0 tw:rounded-lg tw:bg-transparent tw:text-ink tw:text-left tw:[font:inherit]",
  "tw:cursor-pointer tw:hover:bg-paper",
].join(" ");
const INSIDE = "tw:ml-[188px] tw:mr-3 tw:pb-3";
const NAMES = "tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-6 tw:gap-y-1 tw:text-[.84rem] tw:text-muted";

/** What a run's lines share, once: its keys, and when it started. */
function RunHead({ run, hasStart }: { run: LogRun; hasStart: boolean }) {
  return (
    <div class={`aa-ddb-run ${NAMES}`}>
      {run.names.map(({ name, text }) => (
        <span key={`${name} ${text}`} title={text}>
          {name} <span class="tw:font-mono tw:text-[.82rem] tw:text-ink">{shortIds(text)}</span>
        </span>
      ))}
      <span>{`${hasStart ? "started" : "from"} ${timeWords(run.start)}`}</span>
    </div>
  );
}

/** The rest of a message under its first line; all of it when the line shows it cut or shortened. */
function restOf({ message, said }: LogLine): string {
  const [first = "", ...rest] = message.trim().split("\n");
  return first === said ? rest.join("\n") : message.trim();
}

interface InsideProps {
  line: LogLine;
  row: ItemRow;
  /** What's left to say of an item: not its message, nor what the line and the run say. */
  others: string[];
  onOpen: () => void;
}

function Inside({ line, row, others, onOpen }: InsideProps) {
  const rest = restOf(line);
  const fields = others.filter((name) => {
    const text = own(row.cells, name)?.text ?? "";
    return text && text !== EMPTY;
  });
  return (
    <div class={INSIDE}>
      {rest ? (
        <pre class="tw:m-0 tw:mb-2 tw:font-mono tw:text-[.82rem] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
          <WithFiles text={rest} />
        </pre>
      ) : null}
      <dl class="tw:m-0 tw:grid tw:grid-cols-[max-content_minmax(0,1fr)_max-content_minmax(0,1fr)] tw:gap-x-5 tw:gap-y-1 tw:text-[.82rem]">
        <dt class="tw:text-muted">time</dt>
        <dd class="tw:m-0 tw:font-mono">{line.time}</dd>
        {fields.slice(0, FIELDS_MOST).map((name) => {
          const text = own(row.cells, name)?.text ?? "";
          return [
            <dt key={`${name} name`} class="tw:text-muted">
              {name}
            </dt>,
            <dd key={name} class="tw:m-0 tw:font-mono tw:[overflow-wrap:anywhere]" title={text}>
              {shortIds(text)}
            </dd>,
          ];
        })}
      </dl>
      <div class="tw:flex tw:gap-2 tw:mt-3">
        {row.key ? (
          <button type="button" class={GHOST} onClick={onOpen}>
            Open the item
          </button>
        ) : null}
        <CopyLater label="Copy message" text={() => line.message} />
      </div>
    </div>
  );
}

function groupWords({ lines }: LogGroup): { count: string; errors: string } {
  const errors = lines.filter(({ level }) => level === "error").length;
  return { count: counted(lines.length, "line"), errors: errors ? counted(errors, "error") : "" };
}

interface ItemTimelineProps {
  items: ShownItem[];
  /** The table's own key. */
  keys: string[];
  shape: LogShape;
  among: Among;
  words: string;
  onOpen: (key: string) => void;
}

export function ItemTimeline({ items, keys, shape, among, words, onOpen }: ItemTimelineProps) {
  const [opened, setOpened] = useState<ReadonlySet<ItemRow>>(new Set());
  const rows = useMemo(() => items.map(({ row }) => row), [items]);
  const runs = useMemo(() => logRuns(rows, keys, shape), [rows, shape]);
  const toggle = (row: ItemRow) => {
    const next = new Set(opened);
    if (!next.delete(row)) next.add(row);
    setOpened(next);
  };
  const othersOf = (row: ItemRow, run: LogRun) => {
    const said = [...keys, ...Object.values(shape), ...run.names.map(({ name }) => name), ...among.same];
    return Object.keys(row.cells).filter((name) => !said.includes(name));
  };
  return (
    <div class="aa-ddb-timeline tw:flex tw:flex-col tw:gap-6">
      {runs.map((run) => (
        <section key={run.id} aria-label={`Run ${run.names.map(({ text }) => text).join(" ")}`}>
          <RunHead run={run} hasStart={Boolean(shape.start)} />
          {run.groups.map((group) => {
            const { count, errors } = groupWords(group);
            return (
              <div key={group.lines[0]?.at} class="aa-ddb-group tw:mt-2.5 tw:pt-2.5 tw:border-t tw:border-line">
                <div class="tw:flex tw:items-baseline tw:gap-3 tw:px-3 tw:pb-1 tw:text-[.84rem]">
                  <h3 class="tw:m-0 tw:text-[.9rem] tw:font-semibold">{group.name}</h3>
                  <span class="tw:ml-auto tw:text-muted">{count}</span>
                  {errors ? <span class="tw:text-bad">{errors}</span> : null}
                </div>
                {group.lines.map((line) => {
                  const row = rows[line.at] as ItemRow;
                  const isOpen = opened.has(row);
                  return (
                    <div key={row.key || line.at} class={isOpen ? "tw:bg-paper tw:rounded-lg tw:my-0.5" : ""}>
                      <button type="button" class={LINE} aria-expanded={isOpen} onClick={() => toggle(row)}>
                        <span class="tw:font-mono tw:text-[.8rem] tw:text-muted" title={line.time}>
                          {line.when}
                        </span>
                        <span>
                          <LevelBadge level={line.level} word={line.levelWord} />
                        </span>
                        <span
                          class={`tw:min-w-0 tw:text-[.86rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap ${line.level === "error" ? "tw:text-bad tw:font-medium" : ""}`}
                        >
                          <Marked text={line.said} words={words} />
                        </span>
                        <span class={`tw:text-muted ${isOpen ? "tw:rotate-90" : ""}`}>
                          <Icon of={ChevronRight} size={14} alone />
                        </span>
                      </button>
                      {isOpen ? (
                        <Inside line={line} row={row} others={othersOf(row, run)} onOpen={() => onOpen(row.key)} />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
