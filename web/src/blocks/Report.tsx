/**
 * A report drawn from its blocks (POST /api/run's and a job's `reports`): each block by its component, and the ones
 * with none yet as the server's HTML. A long one is laid out in parts (sections.ts, Parts.tsx): its answer on top,
 * then one part at a time beside the list of them, so it reads without a long scroll; a short one, or any when the
 * reader asked for one page, is drawn top to bottom. What only a notebook needs is left out: the "As data" fold and
 * "Ran with" (the page has its own ways to those), and the hint under the next steps that says to run next(1).
 */

import { useState } from "preact/hooks";
import type { Block, ReportBlocks } from "../api/types";
import { TimeSplitView } from "./ApiGateway";
import type { TimeSplitBlock } from "./apiGatewayTypes";
import {
  AnswerView,
  ChunksView,
  CodeView,
  ExchangeBlockView,
  JsonView,
  LinkView,
  PassageView,
  ResultsView,
  SourcesView,
  StepsView,
} from "./Bedrock";
import type {
  AnswerBlock,
  ChunksBlock,
  CodeBlock,
  ExchangeBlock,
  JsonBlock,
  LinkBlock,
  PassageBlock,
  ResultsBlock,
  SourcesBlock,
  StepsBlock,
} from "./bedrockTypes";
import { HtmlBlock, useServiceStyle } from "./Html";
import { Parts, reportViewMode, ViewSwitch } from "./Parts";
import { CheckGridView, FixesView, FlowView, ImageView, MediaView, PagesView, ReportPictures, TreemapView } from "./S3";
import { AccessGridView, PolicyStatementsView } from "./S3Policy";
import { Cards, Findings, Next, Note, Text, Title, Verdict } from "./Shared";
import { reportPictures } from "./s3Parts";
import type {
  AccessGridBlock,
  CheckGridBlock,
  FixesBlock,
  FlowBlock,
  ImageBlock,
  MediaBlock,
  PagesBlock,
  PolicyStatementsBlock,
  TreemapBlock,
} from "./s3Types";
import { FEWEST_SECTIONS, isNotebookOnly, reportLayout } from "./sections";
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

const B_TABBAR = [
  "aa-b-tabbar tw:flex tw:flex-wrap tw:gap-0.5 tw:border-b tw:border-b-line tw:mb-3",
  "tw:[&_button]:py-[5px] tw:[&_button]:px-3 tw:[&_button]:border-0 tw:[&_button]:border-b-2",
  "tw:[&_button]:border-b-transparent tw:[&_button]:[background:none] tw:[&_button]:text-muted",
  "tw:[&_button]:text-[.88rem] tw:[&_button]:cursor-pointer tw:[&_button.aa-on]:border-b-accent",
  "tw:[&_button.aa-on]:text-ink tw:[&_button.aa-on]:font-semibold",
  "tw:motion-safe:[:where(&_button)]:[transition:border-color_.12s_ease,color_.12s_ease]",
].join(" ");
const B_REPORT = [
  "aa-b-report tw:[.aa-b-report_+_&]:mt-4.5 tw:[.aa-b-report_+_&]:pt-3.5 tw:[.aa-b-report_+_&]:border-t",
  "tw:[.aa-b-report_+_&]:border-t-line tw:[&_>_*_+_*]:mt-3.5",
].join(" ");

function Tabs({ block, boxClass }: { block: TabsBlock; boxClass: string }) {
  const [picked, setPicked] = useState(0);
  const shown = block.tabs[picked] ?? block.tabs[0];
  return (
    <section class="aa-b-tabs tw:[&_[role='tabpanel']_>_*_+_*]:mt-3.5">
      <div class={B_TABBAR} role="tablist">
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
      return <BedrockView block={block} boxClass={boxClass} />;
  }
}

/** The Bedrock blocks (bedrockTypes.ts), then the S3 ones. */
function BedrockView({ block, boxClass }: { block: Block; boxClass: string }) {
  switch (block.kind) {
    case "answer":
      return <AnswerView block={block as unknown as AnswerBlock} />;
    case "passage":
      return <PassageView block={block as unknown as PassageBlock} />;
    case "link":
      return <LinkView block={block as unknown as LinkBlock} />;
    case "steps":
      return <StepsView block={block as unknown as StepsBlock} />;
    case "chunks":
      return <ChunksView block={block as unknown as ChunksBlock} />;
    case "code":
      return <CodeView block={block as unknown as CodeBlock} />;
    case "json":
      return <JsonView block={block as unknown as JsonBlock} />;
    case "exchange":
      return <ExchangeBlockView block={block as unknown as ExchangeBlock} />;
    case "sources":
      return <SourcesView block={block as unknown as SourcesBlock} />;
    case "results":
      return <ResultsView block={block as unknown as ResultsBlock} />;
    default:
      return <S3View block={block} boxClass={boxClass} />;
  }
}

/** The S3 blocks (s3Types.ts), API Gateway's (apiGatewayTypes.ts), and the server's HTML for a block with no component yet. */
function S3View({ block, boxClass }: { block: Block; boxClass: string }) {
  switch (block.kind) {
    case "image":
      return <ImageView block={block as unknown as ImageBlock} />;
    case "media":
      return <MediaView block={block as unknown as MediaBlock} />;
    case "pages":
      return <PagesView block={block as unknown as PagesBlock} />;
    case "flow":
      return <FlowView block={block as unknown as FlowBlock} />;
    case "treemap":
      return <TreemapView block={block as unknown as TreemapBlock} />;
    case "fixes":
      return <FixesView block={block as unknown as FixesBlock} />;
    case "check_grid":
      return <CheckGridView block={block as unknown as CheckGridBlock} />;
    case "policy_statements":
      return <PolicyStatementsView block={block as unknown as PolicyStatementsBlock} />;
    case "access_grid":
      return <AccessGridView block={block as unknown as AccessGridBlock} />;
    case "time_split":
      return <TimeSplitView block={block as unknown as TimeSplitBlock} />;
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

/**
 * One report, in parts when it has enough of them and the reader hasn't asked for one page, with the CSS rules its
 * server-drawn blocks added (a chart's) after the stylesheet.
 */
export function ReportView({ report, service }: { report: ReportBlocks; service: string }) {
  useServiceStyle(service);
  const layout = reportLayout(report.blocks);
  const hasParts = layout.sections.length >= FEWEST_SECTIONS;
  const draw = (blocks: Block[]) => <Blocks blocks={blocks} boxClass={report.box_class} />;
  const rules = report.rules.length ? <style>{report.rules.join("\n")}</style> : null;
  const pictures = reportPictures(report.blocks);
  if (!hasParts || reportViewMode.value === "page") {
    return (
      <ReportPictures.Provider value={pictures}>
        <div class={B_REPORT}>
          {rules}
          {hasParts ? <ViewSwitch mode="page" /> : null}
          {draw(report.blocks)}
        </div>
      </ReportPictures.Provider>
    );
  }
  return (
    <ReportPictures.Provider value={pictures}>
      <div class={B_REPORT}>
        {rules}
        <div class="aa-b-head tw:[&:is(html_*):is(html_*)_>_*_+_*]:mt-3.5">{draw(layout.head)}</div>
        <Parts sections={layout.sections} next={layout.next} draw={draw} />
      </div>
    </ReportPictures.Provider>
  );
}

/** A report drawn top to bottom, never in parts: a short one inside something else (a chat's answer). */
export function PlainReport({ report, service }: { report: ReportBlocks; service: string }) {
  useServiceStyle(service);
  const rules = report.rules.length ? <style>{report.rules.join("\n")}</style> : null;
  return (
    <ReportPictures.Provider value={reportPictures(report.blocks)}>
      <div class={B_REPORT}>
        {rules}
        <Blocks blocks={report.blocks} boxClass={report.box_class} />
      </div>
    </ReportPictures.Provider>
  );
}
