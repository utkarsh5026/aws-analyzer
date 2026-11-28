/**
 * A report drawn from its blocks (POST /api/run's and a job's `reports`): each block by its component, and the ones
 * with none yet as the server's HTML. What only a notebook needs is left out: the "As data" fold and "Ran with"
 * (the page has its own ways to those), and the hint under the next steps that says to run next(1).
 */

import { useState } from "preact/hooks";
import type { Block, ReportBlocks } from "../api/types";
import { HtmlBlock, useServiceStyle } from "./Html";
import { Cards, Findings, Next, Note, Text, Title, Verdict } from "./Shared";
import { Table } from "./Table";
import type {
  CardsBlock,
  FindingsBlock,
  HtmlBlock as HtmlBlockShape,
  NextBlock,
  NoteBlock,
  TableBlock,
  TabsBlock,
  TextBlock,
  TitleBlock,
  VerdictBlock,
} from "./types";

/** The blocks a notebook shows that the page doesn't: they say how to do in a cell what the page does itself. */
export const NOTEBOOK_ONLY = new Set(["DataGuide", "Options"]);

function isNotebookOnly(block: Block): boolean {
  return block.kind === "html" && NOTEBOOK_ONLY.has(String(block.block ?? ""));
}

function Tabs({ block, boxClass }: { block: TabsBlock; boxClass: string }) {
  const [picked, setPicked] = useState(0);
  const shown = block.tabs[picked] ?? block.tabs[0];
  return (
    <section class="aa-b-tabs">
      <div class="aa-b-tabbar" role="tablist">
        {block.tabs.map((tab, index) => (
          <button
            key={tab.name}
            type="button"
            role="tab"
            aria-selected={index === picked}
            class={index === picked ? "aa-on" : ""}
            onClick={() => setPicked(index)}
          >
            {tab.name}
          </button>
        ))}
      </div>
      <div role="tabpanel">{shown ? <Blocks blocks={shown.blocks} boxClass={boxClass} /> : null}</div>
    </section>
  );
}

function BlockView({ block, boxClass }: { block: Block; boxClass: string }) {
  switch (block.kind) {
    case "title":
      return <Title block={block as unknown as TitleBlock} />;
    case "cards":
      return <Cards block={block as unknown as CardsBlock} />;
    case "verdict":
      return <Verdict block={block as unknown as VerdictBlock} />;
    case "note":
      return <Note block={block as unknown as NoteBlock} />;
    case "findings":
      return <Findings block={block as unknown as FindingsBlock} />;
    case "text":
      return <Text block={block as unknown as TextBlock} />;
    case "table":
      return <Table block={block as unknown as TableBlock} />;
    case "next":
      return <Next block={block as unknown as NextBlock} />;
    case "tabs":
      return <Tabs block={block as unknown as TabsBlock} boxClass={boxClass} />;
    default:
      return <HtmlBlock html={(block as unknown as HtmlBlockShape).html ?? ""} boxClass={boxClass} />;
  }
}

function Blocks({ blocks, boxClass }: { blocks: Block[]; boxClass: string }) {
  return (
    <>
      {blocks
        .filter((block) => !isNotebookOnly(block))
        .map((block, index) => (
          <BlockView key={index} block={block} boxClass={boxClass} />
        ))}
    </>
  );
}

/** One report: its blocks, and the CSS rules its server-drawn blocks added (a chart's), after the stylesheet. */
export function ReportView({ report, service }: { report: ReportBlocks; service: string }) {
  useServiceStyle(service);
  return (
    <div class="aa-b-report">
      {report.rules.length ? <style>{report.rules.join("\n")}</style> : null}
      <Blocks blocks={report.blocks} boxClass={report.box_class} />
    </div>
  );
}
