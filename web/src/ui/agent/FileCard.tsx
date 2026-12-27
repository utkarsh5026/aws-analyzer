/**
 * A file the agent made for an answer (save_file): its name and size with Download, where its values were copied from
 * and that each was compared with it, what was kept, what to know before using it, and its first rows. The agent never
 * writes a value itself, so what's worth checking is the source and what was kept, which is what the card says.
 */

import { CircleCheck, Download, FileSpreadsheet, Info, TriangleAlert } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { AgentFileInfo } from "../../api/agent";
import { fileAddress, fileShape, markedParts } from "../../lib/agent";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const CARD = "aa-ag-file tw:m-0 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:overflow-hidden";
const LINE = "tw:m-0 tw:flex tw:items-start tw:gap-2 tw:text-[.84rem] tw:leading-[1.5]";
const ICON = "tw:shrink-0 tw:mt-[3px]";
const CELL = [
  "tw:py-1.5 tw:px-3 tw:text-left tw:whitespace-nowrap tw:max-w-[260px] tw:truncate tw:border-t tw:border-line",
  "tw:font-normal",
].join(" ");

type Cites = (text: string) => ComponentChildren;

function Source({ text, cites }: { text: string; cites: Cites }) {
  return (
    <>
      {markedParts(text).map((part) => (
        <span key={part}>{/^\[\d+\]$/.test(part) ? cites(part) : part}</span>
      ))}
    </>
  );
}

function Checked({ file, cites }: { file: AgentFileInfo; cites: Cites }) {
  const count = file.checked.toLocaleString("en-US");
  return (
    <p class={`aa-ag-file-checked ${LINE}`}>
      <CircleCheck size={15} aria-hidden="true" class={`${ICON} tw:text-ok`} />
      <span>
        Copied from <Source text={file.source} cites={cites} />. {count} values read back and compared with it: all the
        same.
      </span>
    </p>
  );
}

function FirstRows({ file }: { file: AgentFileInfo }) {
  const width = file.preview[0]?.length ?? 0;
  const columns = file.columns.slice(0, width);
  const rest = [
    file.rows > file.preview.length ? `${(file.rows - file.preview.length).toLocaleString("en-US")} more rows` : "",
    file.columns.length > width ? `${file.columns.length - width} more columns` : "",
  ].filter(Boolean);
  return (
    <div class="tw:overflow-x-auto tw:border-t tw:border-line tw:bg-paper-2/40">
      <table class="aa-ag-file-rows tw:border-collapse tw:text-[.8rem]">
        <thead>
          <tr>
            {columns.map((name) => (
              <th key={name} scope="col" class={`${CELL} tw:border-t-0 tw:text-muted`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {file.preview.map((row, number) => (
            <tr key={`${number}:${row.join()}`}>
              {row.map((cell, place) => (
                <td key={columns[place]} class={CELL} title={cell}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rest.length ? (
        <p class="tw:m-0 tw:py-1.5 tw:px-3 tw:text-muted tw:text-[.78rem] tw:border-t tw:border-line">
          and {rest.join(", ")} in the file
        </p>
      ) : null}
    </div>
  );
}

/** One file the agent made, under its answer. */
export function FileCard({ file, cites }: { file: AgentFileInfo; cites: Cites }) {
  return (
    <section class={CARD} aria-label={file.name}>
      <header class="tw:flex tw:items-center tw:gap-2.5 tw:py-2 tw:px-3 tw:border-b tw:border-line">
        <Icon of={FileSpreadsheet} />
        <span class="tw:font-semibold tw:text-[.9rem] tw:truncate">{file.name}</span>
        <span class="tw:text-muted tw:text-[.78rem] tw:whitespace-nowrap">
          {fileShape(file)} · {humanSize(file.size)}
        </span>
        <a class={`${GHOST} tw:ml-auto tw:no-underline`} href={fileAddress(file.id)} download={file.name}>
          <Icon of={Download} />
          Download
        </a>
      </header>
      <div class="tw:flex tw:flex-col tw:gap-1.5 tw:py-2.5 tw:px-3">
        {file.partial ? (
          <p class={`aa-ag-file-partial ${LINE} tw:text-warn`}>
            <TriangleAlert size={15} aria-hidden="true" class={ICON} />
            <span>
              Only a part of what there is: <Source text={file.partial} cites={cites} />.
            </span>
          </p>
        ) : null}
        <Checked file={file} cites={cites} />
        {file.steps.length ? <p class="tw:m-0 tw:pl-[23px] tw:text-[.84rem]">Then {file.steps.join("; ")}.</p> : null}
        {file.notes.map((note) => (
          <p key={note} class={`${LINE} tw:text-muted`}>
            <Info size={15} aria-hidden="true" class={ICON} />
            <span>{note}</span>
          </p>
        ))}
      </div>
      <FirstRows file={file} />
    </section>
  );
}
