/**
 * A bucket policy as s3/blocks.py's JSON sends it, drawn two ways: each statement as its sentence over who (grouped
 * by account), what it lets them read and change, and where; and every statement merged into one grid of who can
 * do what, a dot per kind of action, with filters for other accounts and for who can change data. Every name is
 * text (JSX escapes it): it comes from the policy.
 */

import { useState } from "preact/hooks";
import { B_H, CHIP } from "../ui/look";
import { Prose } from "./actions";
import { type AccessFilter, cellLook, cellWords, filteredGroups, rowCount } from "./policyParts";
import type {
  AccessColumn,
  AccessGridBlock,
  AccessGroup,
  AccessRow,
  PolicyStatementsBlock,
  StatementSummary,
  WhoGroup,
} from "./s3Types";

const OPEN_GROUP_NAMES = 8;

const POL_CARD = [
  "aa-s3-pol tw:py-3.5 tw:px-4 tw:border tw:border-line tw:rounded-[10px] tw:bg-paper",
  "tw:[&.aa-tone-warn]:border-l-3 tw:[&.aa-tone-warn]:border-l-warn",
  "tw:[&.aa-tone-bad]:border-l-3 tw:[&.aa-tone-bad]:border-l-bad",
].join(" ");
const POL_HEAD = "aa-s3-pol-head tw:flex tw:items-center tw:gap-2.5 tw:text-muted tw:text-[.8rem]";
const POL_EFFECT = [
  "aa-s3-pol-effect tw:py-[1px] tw:px-2.5 tw:rounded-full tw:bg-paper-2 tw:text-ink tw:font-semibold",
  "tw:[&.aa-deny]:bg-bad-soft tw:[&.aa-deny]:text-bad",
].join(" ");
const POL_SAY = "aa-s3-pol-say tw:mt-2 tw:mb-3.5 tw:max-w-[48rem] tw:text-[1.02rem] tw:leading-[1.5]";
const POL_COLS = [
  "aa-s3-pol-cols tw:grid tw:gap-[18px] tw:grid-cols-1",
  "tw:min-[760px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]",
].join(" ");
const POL_LABEL = "aa-s3-pol-label tw:m-0 tw:mb-1.5 tw:text-muted tw:text-[.7rem] tw:font-semibold tw:uppercase";
const POL_GROUP = [
  "aa-s3-pol-group tw:mb-1.5 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:bg-paper-2 tw:text-[.85rem]",
  "tw:[&.aa-tone-warn]:bg-warn-soft tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&_summary]:cursor-pointer tw:[&_summary]:flex tw:[&_summary]:items-baseline tw:[&_summary]:gap-2",
].join(" ");
const POL_TAG = [
  "aa-s3-pol-tag tw:ml-auto tw:py-0 tw:px-2 tw:rounded-full tw:bg-surface tw:text-muted tw:text-[.7rem]",
  "tw:whitespace-nowrap tw:[.aa-tone-warn_&]:text-warn",
].join(" ");
const POL_NAMES = [
  "aa-s3-pol-names tw:m-0 tw:mt-1.5 tw:p-0 tw:list-none tw:grid tw:gap-0.5 tw:font-mono tw:text-[.8rem]",
  "tw:[overflow-wrap:anywhere]",
].join(" ");
const POL_CAN = [
  "aa-s3-pol-can tw:mb-1.5 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:bg-paper-2 tw:text-[.85rem] tw:leading-[1.45]",
  "tw:[&.aa-change]:bg-warn-soft tw:[&_small]:block tw:[&_small]:text-muted tw:[&_small]:text-[.72rem]",
].join(" ");
const POL_ON = "aa-s3-pol-on tw:m-0 tw:p-0 tw:list-none tw:text-[.85rem] tw:leading-[1.6] tw:[overflow-wrap:anywhere]";
const POL_QUIET = [
  "aa-s3-pol-quiet tw:mt-1 tw:text-muted tw:text-[.78rem] tw:[&_summary]:cursor-pointer",
  "tw:[&_ul]:m-0 tw:[&_ul]:mt-1 tw:[&_ul]:pl-4 tw:[&_ul]:[overflow-wrap:anywhere]",
].join(" ");
const ACC_TOOLS = "aa-s3-acc-tools tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mb-2 tw:text-muted tw:text-[.8rem]";
const ACC_BOX = "aa-s3-acc-box tw:overflow-x-auto tw:border tw:border-line tw:rounded-[10px]";
const ACC_TABLE = [
  "aa-s3-acc tw:w-full tw:[border-collapse:collapse] tw:text-[.85rem]",
  "tw:[&_:is(th,td)]:py-1.5 tw:[&_:is(th,td)]:px-2.5 tw:[&_:is(th,td)]:border-t tw:[&_:is(th,td)]:border-t-line",
  "tw:[&_thead_th]:border-t-0 tw:[&_thead_th]:text-muted tw:[&_thead_th]:text-[.7rem]",
  "tw:[&_thead_th]:font-semibold tw:[&_thead_th]:uppercase tw:[&_thead_th]:whitespace-nowrap",
].join(" ");
const ACC_GROUP = [
  "aa-s3-acc-group tw:bg-paper-2 tw:text-left tw:font-normal",
  "tw:[&_code]:font-mono tw:[&_code]:text-[.8rem] tw:[&_small]:text-muted tw:[&_small]:ml-2",
].join(" ");
const ACC_NAME = [
  "aa-s3-acc-name tw:text-left tw:font-mono tw:font-normal tw:text-[.82rem] tw:max-w-[22rem] tw:truncate",
  "tw:[&.aa-tone-warn]:text-warn tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-bad]:font-semibold",
].join(" ");
const ACC_WHERE = "aa-s3-acc-where tw:text-muted tw:[overflow-wrap:anywhere]";
const DOT = [
  "aa-s3-dot tw:inline-block tw:w-[11px] tw:h-[11px] tw:rounded-full tw:align-middle",
  "tw:[&.aa-allow]:bg-muted tw:[&.aa-change]:bg-warn tw:[&.aa-deny]:bg-bad tw:[&.aa-deny]:rounded-[2px]",
  "tw:[&.aa-if]:border-2 tw:[&.aa-if]:border-muted tw:[&.aa-none]:border tw:[&.aa-none]:border-line-2",
].join(" ");
const ACC_KEY = "aa-s3-acc-key tw:flex tw:flex-wrap tw:gap-4 tw:mt-2 tw:text-muted tw:text-[.78rem]";

const FILTERS: { key: AccessFilter; label: string }[] = [
  { key: "all", label: "Everyone named" },
  { key: "other", label: "Other accounts" },
  { key: "changes", label: "Can change data" },
];

function GroupFold({ group }: { group: WhoGroup }) {
  if (group.label === "everyone") {
    return (
      <div class={`${POL_GROUP} aa-tone-${group.tone || "none"} tw:flex tw:items-baseline tw:gap-2`}>
        <b>{group.names.join(", ")}</b>
        <i class={POL_TAG}>{group.label}</i>
      </div>
    );
  }
  const open = group.names.length <= OPEN_GROUP_NAMES || Boolean(group.tone);
  return (
    <details class={`${POL_GROUP} aa-tone-${group.tone || "none"}`} open={open}>
      <summary>
        {group.counted ? <b>{group.counted}</b> : null}
        {group.account ? <code class="tw:font-mono tw:text-[.8rem]">{group.account}</code> : null}
        <i class={POL_TAG}>{group.label}</i>
      </summary>
      <ul class={POL_NAMES}>
        {group.names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </details>
  );
}

function CanList({ statement }: { statement: StatementSummary }) {
  const isDeny = statement.effect === "Deny";
  return (
    <>
      {statement.reads.length ? (
        <div class={POL_CAN}>
          <small>{isDeny ? "Can't read" : "Read"}</small>
          {statement.reads.join(", ")}
        </div>
      ) : null}
      {statement.changes.length ? (
        <div class={`${POL_CAN} aa-change`}>
          <small>{isDeny ? "Can't change" : "Change"}</small>
          {statement.changes.join(", ")}
        </div>
      ) : null}
      {statement.covered_actions.length ? (
        <p class={POL_QUIET}>{`Also listed, already covered: ${statement.covered_actions.join(", ")}`}</p>
      ) : null}
    </>
  );
}

function WhereList({ statement }: { statement: StatementSummary }) {
  const covered = statement.covered_resources;
  return (
    <>
      <ul class={POL_ON}>
        {statement.where.map((place) => (
          <li key={place}>{place}</li>
        ))}
      </ul>
      {covered.length ? (
        <details class={POL_QUIET}>
          <summary>{`${covered.length.toLocaleString("en-US")} more already covered, so they change nothing`}</summary>
          <ul>
            {covered.map((place) => (
              <li key={place}>{place}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function StatementCard({ statement }: { statement: StatementSummary }) {
  const when = statement.conditions.length ? `only when ${statement.conditions.join("; ")}` : "no conditions";
  const effect = statement.effect === "Deny" ? "aa-deny" : "aa-allow";
  return (
    <article class={`${POL_CARD} aa-tone-${statement.tone || "none"}`}>
      <div class={POL_HEAD}>
        <span class={`${POL_EFFECT} ${effect}`}>{statement.effect}</span>
        <span>{`Statement ${statement.sid} · ${when}`}</span>
      </div>
      <p class={POL_SAY}>{statement.sentence}</p>
      <div class={POL_COLS}>
        <div>
          <h4 class={POL_LABEL}>Who</h4>
          {statement.groups.map((group) => (
            <GroupFold key={`${group.label}-${group.account}`} group={group} />
          ))}
        </div>
        <div>
          <h4 class={POL_LABEL}>Can</h4>
          <CanList statement={statement} />
        </div>
        <div>
          <h4 class={POL_LABEL}>On</h4>
          <WhereList statement={statement} />
        </div>
      </div>
    </article>
  );
}

export function PolicyStatementsView({ block }: { block: PolicyStatementsBlock }) {
  return (
    <section class="aa-s3-policy tw:grid tw:gap-3">
      {block.title ? (
        <h3 class={B_H}>
          <Prose parts={block.title_parts} />
        </h3>
      ) : null}
      {block.statements.map((statement) => (
        <StatementCard key={statement.sid} statement={statement} />
      ))}
    </section>
  );
}

function Dot({ cell, column, row }: { cell: string; column: AccessColumn; row: AccessRow }) {
  const words = cellWords(cell, column, row.sids);
  return <span class={`${DOT} aa-${cellLook(cell, column)}`} role="img" aria-label={words} title={words} />;
}

function GroupRows({ group, columns }: { group: AccessGroup; columns: AccessColumn[] }) {
  return (
    <>
      <tr>
        <th class={ACC_GROUP} colSpan={columns.length + 2} scope="rowgroup">
          {group.account ? <code>{`${group.account} `}</code> : null}
          <i class={POL_TAG}>{group.group}</i>
          {group.counted ? <small>{group.counted}</small> : null}
        </th>
      </tr>
      {group.rows.map((row) => (
        <tr key={row.text}>
          <th class={`${ACC_NAME} aa-tone-${row.tone || "none"}`} scope="row" title={row.text}>
            {row.name}
          </th>
          {row.cells.map((cell, index) => (
            <td key={columns[index]?.key ?? index} class="tw:text-center">
              <Dot cell={cell} column={columns[index] as AccessColumn} row={row} />
            </td>
          ))}
          <td class={ACC_WHERE} title={row.where.join("\n")}>
            {row.where_text}
          </td>
        </tr>
      ))}
    </>
  );
}

function Legend() {
  const looks: [string, string][] = [
    ["allow", "allowed"],
    ["change", "allowed, changes data"],
    ["if", "only under a condition"],
    ["deny", "denied"],
    ["none", "not allowed"],
  ];
  return (
    <div class={ACC_KEY}>
      {looks.map(([look, words]) => (
        <span key={look} class="tw:inline-flex tw:items-center tw:gap-1.5">
          <span class={`${DOT} aa-${look}`} aria-hidden="true" />
          {words}
        </span>
      ))}
    </div>
  );
}

export function AccessGridView({ block }: { block: AccessGridBlock }) {
  const [filter, setFilter] = useState<AccessFilter>("all");
  const groups = filteredGroups(block.groups, block.columns, filter);
  const total = rowCount(block.groups);
  return (
    <section class="aa-s3-access">
      {block.title ? (
        <h3 class={B_H}>
          <Prose parts={block.title_parts} />
        </h3>
      ) : null}
      <div class={ACC_TOOLS}>
        {FILTERS.map((each) => (
          <button
            key={each.key}
            type="button"
            class={`${CHIP}${filter === each.key ? " aa-on" : ""}`}
            aria-pressed={filter === each.key}
            onClick={() => setFilter(each.key)}
          >
            {`${each.label} · ${rowCount(filteredGroups(block.groups, block.columns, each.key))}`}
          </button>
        ))}
        {filter !== "all" ? <span>{`${rowCount(groups)} of ${total} shown`}</span> : null}
      </div>
      <div class={ACC_BOX}>
        <table class={ACC_TABLE}>
          <thead>
            <tr>
              <th class="tw:text-left">Who</th>
              {block.columns.map((column) => (
                <th key={column.key} class={column.changes ? "tw:text-warn" : ""}>
                  {column.title}
                </th>
              ))}
              <th class="tw:text-left">Where</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <GroupRows key={`${group.group}-${group.account}`} group={group} columns={block.columns} />
            ))}
          </tbody>
        </table>
      </div>
      <Legend />
      {block.notes.map((note, index) => (
        <p key={index} class={POL_QUIET}>
          <Prose parts={note} />
        </p>
      ))}
    </section>
  );
}
