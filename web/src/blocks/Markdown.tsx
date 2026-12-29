/**
 * An answer's markdown drawn from the tree the server parsed it into (_bedrock/markdown.py's _MarkdownTree), so the
 * page never parses a model's text: paragraphs, headings, lists, quotes, code with a copy button (Python, JSON and
 * shell in colour, from the tokens the server sends), tables, bold, italic, code and links, the cited runs shaded and
 * each [n] after its span. Every piece is text (JSX escapes it), and a link opens only http(s) and mailto addresses.
 *
 * Two looks: `compact`, for an answer inside a report (Bedrock's), and `document`, for an answer that is the page (the
 * agent's): headings at four sizes with room above them, lines kept to a readable length, tables as a ruled card and
 * code under a bar naming its language.
 */

import { type ComponentChildren, createContext } from "preact";
import { useContext } from "preact/hooks";
import { isAwsCli } from "../lib/shell";
import { CodeText as ColouredText } from "../ui/Coloured";
import { CopyButton } from "./actions";
import { safeHref } from "./bedrockParts";
import type { InlineNode, MarkdownNode } from "./bedrockTypes";

const MD_CITED = [
  "aa-md-cited tw:bg-accent-soft tw:rounded-[3px] tw:[box-decoration-break:clone]",
  "tw:[-webkit-box-decoration-break:clone]",
].join(" ");
const MD_TABLE = [
  "aa-md-table tw:mt-0 tw:mx-0 tw:mb-[.7em] tw:overflow-auto tw:[&_table]:[border-collapse:collapse]",
  "tw:[&_table]:text-[.88rem] tw:[&_:is(th,td)]:py-1 tw:[&_:is(th,td)]:px-2.5 tw:[&_:is(th,td)]:border",
  "tw:[&_:is(th,td)]:border-line tw:[&_:is(th,td)]:text-left tw:[&_th]:bg-paper tw:[&_th]:font-semibold",
  "tw:[&_.aa-md-center]:text-center tw:[&_.aa-md-right]:text-right",
  "tw:[&_.aa-md-right]:[font-variant-numeric:tabular-nums]",
].join(" ");
const MD_CODE = [
  "aa-md-code tw:relative tw:mt-0 tw:mx-0 tw:mb-[.7em] tw:[&_pre]:m-0 tw:[&_pre]:py-2.5 tw:[&_pre]:px-3",
  "tw:[&_pre]:border tw:[&_pre]:border-line tw:[&_pre]:rounded-lg tw:[&_pre]:bg-paper",
  "tw:[&_pre]:overflow-auto tw:[&_pre_code]:p-0 tw:[&_pre_code]:[background:none]",
  "tw:[&_pre_code]:text-[.8rem]",
].join(" ");
const MD = [
  "aa-md tw:leading-[1.65] tw:[overflow-wrap:anywhere] tw:[&_>_:first-child]:mt-0",
  "tw:[&_>_:last-child]:mb-0 tw:[&_p]:mt-0 tw:[&_p]:mx-0 tw:[&_p]:mb-[.7em] tw:[&_ul]:mt-0",
  "tw:[&_ul]:mx-0 tw:[&_ul]:mb-[.7em] tw:[&_ol]:mt-0 tw:[&_ol]:mx-0 tw:[&_ol]:mb-[.7em]",
  "tw:[&_blockquote]:mt-0 tw:[&_blockquote]:mx-0 tw:[&_blockquote]:mb-[.7em] tw:[&_ul]:pl-[1.4em]",
  "tw:[&_ol]:pl-[1.4em] tw:[&_h3]:mt-[.9em] tw:[&_h3]:mx-0 tw:[&_h3]:mb-[.4em] tw:[&_h3]:font-semibold",
  "tw:[&_h4]:mt-[.9em] tw:[&_h4]:mx-0 tw:[&_h4]:mb-[.4em] tw:[&_h4]:text-[1rem] tw:[&_h4]:font-semibold",
  "tw:[&_h5]:mt-[.9em] tw:[&_h5]:mx-0 tw:[&_h5]:mb-[.4em] tw:[&_h5]:text-[1rem] tw:[&_h5]:font-semibold",
  "tw:[&_h3]:text-[1.08rem] tw:[&_hr]:border-0 tw:[&_hr]:border-t tw:[&_hr]:border-t-line",
  "tw:[&_hr]:my-[1em] tw:[&_hr]:mx-0 tw:[&_blockquote]:pl-[.9em] tw:[&_blockquote]:border-l-3",
  "tw:[&_blockquote]:border-l-line-2 tw:[&_blockquote]:text-muted tw:[&_code]:py-[1px] tw:[&_code]:px-1",
  "tw:[&_code]:rounded-sm tw:[&_code]:bg-paper tw:[&_code]:[font:.86em_var(--mono)]",
  "tw:[&_a]:text-accent",
].join(" ");

/** A code token's colour, by its class from _kit/highlight.py (aa-tok-pk, -pf, -pa, -pc, -jk, -js, -jn, -jl). */
export const CODE_TOKEN = [
  "aa-tok tw:[:where(&).aa-tok-jk]:[color:var(--ft-document)]",
  "tw:[:where(&).aa-tok-pf]:[color:var(--ft-document)] tw:[:where(&).aa-tok-js]:[color:var(--ft-table)]",
  "tw:[:where(&).aa-tok-jn]:[color:var(--ft-model)] tw:[:where(&).aa-tok-jl]:[color:var(--ft-image)]",
  "tw:[:where(&).aa-tok-pk]:[color:var(--ft-image)] tw:[:where(&).aa-tok-pa]:text-accent-deep",
  "tw:[:where(&).aa-tok-pc]:text-muted tw:[:where(&).aa-tok-pc]:italic",
].join(" ");

const DOC_TEXT = [
  "aa-md aa-md-doc tw:text-ink tw:leading-[1.75] tw:[overflow-wrap:anywhere]",
  "tw:[&>:first-child]:mt-0! tw:[&>:last-child]:mb-0!",
  "tw:[&>:is(p,ul,ol,blockquote,h2,h3,h4,h5)]:max-w-[72ch]",
  "tw:[&_p]:m-0 tw:[&_p]:mb-[1em] tw:[&_strong]:font-semibold tw:[&_a]:text-accent",
  "tw:[&_a]:underline tw:[&_a]:decoration-accent/40 tw:[&_a]:underline-offset-2 tw:[&_a:hover]:decoration-accent",
].join(" ");
const DOC_HEADINGS = [
  "tw:[&_:is(h2,h3,h4,h5)]:mx-0 tw:[&_:is(h2,h3,h4,h5)]:text-ink tw:[&_:is(h2,h3,h4,h5)]:font-semibold",
  "tw:[&_.aa-md-h1]:text-[1.42rem] tw:[&_.aa-md-h1]:leading-[1.3] tw:[&_.aa-md-h1]:mt-[1.7em]",
  "tw:[&_.aa-md-h1]:mb-[.6em] tw:[&_.aa-md-h1]:tracking-[-.012em]",
  "tw:[&_.aa-md-h2]:text-[1.18rem] tw:[&_.aa-md-h2]:leading-[1.35] tw:[&_.aa-md-h2]:mt-[1.9em]",
  "tw:[&_.aa-md-h2]:mb-[.7em] tw:[&_.aa-md-h2]:pb-[.4em] tw:[&_.aa-md-h2]:border-b tw:[&_.aa-md-h2]:border-line",
  "tw:[&_.aa-md-h2]:tracking-[-.008em]",
  "tw:[&_.aa-md-h3]:text-[1.03rem] tw:[&_.aa-md-h3]:leading-[1.4] tw:[&_.aa-md-h3]:mt-[1.6em]",
  "tw:[&_.aa-md-h3]:mb-[.45em]",
  "tw:[&_.aa-md-h4]:text-[.76rem]",
  "tw:[&_.aa-md-h4]:text-muted! tw:[&_.aa-md-h4]:mt-[1.6em] tw:[&_.aa-md-h4]:mb-[.5em]",
].join(" ");
const DOC_BLOCKS = [
  "tw:[&_:is(ul,ol)]:m-0 tw:[&_:is(ul,ol)]:mb-[1em] tw:[&_:is(ul,ol)]:pl-[1.5em]",
  "tw:[&_li]:pl-[.3em] tw:[&_li+li]:mt-[.45em] tw:[&_li::marker]:text-muted tw:[&_ol>li::marker]:font-semibold",
  "tw:[&_ol>li::marker]:[font-variant-numeric:tabular-nums] tw:[&_li_:is(ul,ol)]:mt-[.45em] tw:[&_li_:is(ul,ol)]:mb-0",
  "tw:[&_li_p]:mb-[.5em] tw:[&_li>:last-child]:mb-0",
  "tw:[&_blockquote]:m-0 tw:[&_blockquote]:mb-[1em] tw:[&_blockquote]:py-[.6em] tw:[&_blockquote]:px-[1.1em]",
  "tw:[&_blockquote]:border-l-3 tw:[&_blockquote]:border-l-accent tw:[&_blockquote]:rounded-r-md",
  "tw:[&_blockquote]:bg-paper tw:[&_blockquote_p:last-child]:mb-0",
  "tw:[&_hr]:border-0 tw:[&_hr]:border-t tw:[&_hr]:border-t-line tw:[&_hr]:my-[2em] tw:[&_hr]:mx-0",
  "tw:[&_:not(pre)>code]:py-[.1em] tw:[&_:not(pre)>code]:px-[.38em] tw:[&_:not(pre)>code]:rounded-[4px]",
  "tw:[&_:not(pre)>code]:bg-paper-2 tw:[&_:not(pre)>code]:[font:.86em_var(--mono)]",
  "tw:[&_:not(pre)>code]:[box-decoration-break:clone] tw:[&_:not(pre)>code]:[-webkit-box-decoration-break:clone]",
].join(" ");
const DOC = [DOC_TEXT, DOC_HEADINGS, DOC_BLOCKS].join(" ");
const DOC_TABLE = [
  "aa-md-table tw:my-[1.3em] tw:overflow-auto tw:border tw:border-line tw:rounded-lg tw:bg-surface",
  "tw:[&_table]:w-full tw:[&_table]:[border-collapse:collapse] tw:[&_table]:text-[.92rem]",
  "tw:[&_:is(th,td)]:py-2.5 tw:[&_:is(th,td)]:px-4 tw:[&_:is(th,td)]:text-left tw:[&_:is(th,td)]:align-top",
  "tw:[&_th]:py-2 tw:[&_th]:bg-paper tw:[&_th]:text-muted tw:[&_th]:text-[.72rem] tw:[&_th]:font-semibold",
  "tw:[&_th]:border-b tw:[&_th]:border-line tw:[&_th]:whitespace-nowrap",
  "tw:[&_tbody_tr+tr_td]:border-t tw:[&_tbody_tr+tr_td]:border-line tw:[&_tbody_tr:hover]:bg-paper/60",
  "tw:[&_.aa-md-center]:text-center! tw:[&_.aa-md-right]:text-right!",
  "tw:[&_.aa-md-right]:[font-variant-numeric:tabular-nums]",
].join(" ");
const DOC_CODE = [
  "aa-md-code tw:my-[1.2em] tw:border tw:border-line tw:rounded-lg tw:bg-paper tw:overflow-hidden",
  "tw:[&_pre]:m-0 tw:[&_pre]:py-3 tw:[&_pre]:px-4 tw:[&_pre]:overflow-auto",
  "tw:[&_pre]:[font:.84rem/1.7_var(--mono)] tw:[&_pre_code]:[font:inherit]",
].join(" ");
const DOC_CODE_BAR = [
  "aa-md-code-bar tw:flex tw:items-center tw:justify-between tw:gap-3 tw:min-h-[34px] tw:py-1 tw:pl-4 tw:pr-1.5",
  "tw:border-b tw:border-line tw:bg-paper-2/55 tw:text-muted tw:[font:.72rem_var(--mono)]",
].join(" ");

/** How a block of markdown is laid out: inside a report, or as the page itself. */
export type MarkdownLook = "compact" | "document";

const LookContext = createContext<MarkdownLook>("compact");

/**
 * How an answer's [n] markers are drawn, where a page has something to link them to (the agent's page: the tool call
 * each cites); null draws them as plain superscripts.
 */
export const MarkContext = createContext<((text: string) => ComponentChildren) | null>(null);

/**
 * How an answer's plain words are drawn, where a page links something in them (the code editor: the lines it names);
 * null draws them as they are. Words in code and links aren't passed through it.
 */
export const TextContext = createContext<((text: string) => ComponentChildren) | null>(null);

function Words({ text, cited }: { text: string; cited: boolean }): ComponentChildren {
  const drawText = useContext(TextContext) ?? String;
  if (cited) return <span class={MD_CITED}>{drawText(text)}</span>;
  return drawText(text);
}

function Mark({ text }: { text: string }) {
  const drawMark = useContext(MarkContext);
  if (drawMark) return <>{drawMark(text)}</>;
  return <sup class="aa-md-mark tw:ml-[1px] tw:text-accent-deep tw:text-[.7em] tw:font-semibold">{text}</sup>;
}

function Wrapped({ node, children }: { node: InlineNode; children: ComponentChildren }) {
  switch (node.t) {
    case "em":
      return <em>{children}</em>;
    case "strong":
      return <strong>{children}</strong>;
    case "strongem":
      return (
        <strong>
          <em>{children}</em>
        </strong>
      );
    case "del":
      return <del>{children}</del>;
    case "code":
      return <code>{children}</code>;
    default:
      return <>{children}</>;
  }
}

function Inline({ node }: { node: InlineNode }) {
  if (node.t === "text") return <Words text={node.text} cited={Boolean(node.cited)} />;
  if (node.t === "mark") return <Mark text={node.text} />;
  if (node.t === "br") return <br />;
  const children = <Inlines nodes={node.children} />;
  if (node.t === "code")
    return <TextContext.Provider value={null}>{<Wrapped node={node}>{children}</Wrapped>}</TextContext.Provider>;
  if (node.t !== "a") return <Wrapped node={node}>{children}</Wrapped>;
  const href = safeHref(node.href);
  if (!href) return children;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      <TextContext.Provider value={null}>{children}</TextContext.Provider>
    </a>
  );
}

/** Inline markdown nodes in order. */
export function Inlines({ nodes }: { nodes: InlineNode[] }) {
  return (
    <>
      {nodes.map((node, index) => (
        <Inline key={index} node={node} />
      ))}
    </>
  );
}

const DEEPEST_HEADING = 4;

/**
 * A heading. In a report every level is a small one (h3 to h5, under the report's own title); in a document each
 * level keeps its own size (h2 to h5, under the page's title), its class saying which (aa-md-h1 to aa-md-h4).
 */
function Heading({ level, children }: { level: number; children: ComponentChildren }) {
  const look = useContext(LookContext);
  const depth = Math.min(Math.max(level, 1), DEEPEST_HEADING);
  const name = `aa-md-h${depth}`;
  if (look === "document") {
    if (depth === 1) return <h2 class={name}>{children}</h2>;
    if (depth === 2) return <h3 class={name}>{children}</h3>;
    if (depth === 3) return <h4 class={name}>{children}</h4>;
    return <h5 class={name}>{children}</h5>;
  }
  if (level <= 2) return <h3 class={name}>{children}</h3>;
  if (level === 3) return <h4 class={name}>{children}</h4>;
  return <h5 class={name}>{children}</h5>;
}

/** A column's alignment, as the server writes it ('l', 'c', 'r'; '' for none), as its cells' class. */
const ALIGN_CLASS: Record<string, string | undefined> = { c: "aa-md-center", r: "aa-md-right" };

function Table({ node }: { node: Extract<MarkdownNode, { t: "table" }> }) {
  const align = (column: number) => ALIGN_CLASS[node.aligns[column] ?? ""];
  return (
    <div class={useContext(LookContext) === "document" ? DOC_TABLE : MD_TABLE}>
      <table>
        <thead>
          <tr>
            {node.header.map((cell, column) => (
              <th key={column} class={align(column)}>
                <Inlines nodes={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {node.rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column} class={align(column)}>
                  <Inlines nodes={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function List({ node }: { node: Extract<MarkdownNode, { t: "list" }> }) {
  const items = node.items.map((item, index) => (
    <li key={index}>
      <MarkdownBlocks nodes={item} tight={!node.loose} />
    </li>
  ));
  return node.ordered ? <ol start={node.start}>{items}</ol> : <ul>{items}</ul>;
}

/**
 * A code block's text: in colour when the server sent its tokens, else as its pieces (with any citation). An AWS CLI
 * command is drawn as the page draws its own, a long one over several lines.
 */
function CodeText({ node }: { node: Extract<MarkdownNode, { t: "code" }> }) {
  if (!node.tokens) return <Inlines nodes={node.children} />;
  if (isAwsCli(node.text)) return <ColouredText text={node.text} language="shell" />;
  return (
    <>
      {node.tokens.map(([text, colour], index) =>
        colour ? (
          <span key={index} class={`${CODE_TOKEN} aa-tok-${colour}`}>
            {text}
          </span>
        ) : (
          text
        ),
      )}
    </>
  );
}

function CodeBlock({ node }: { node: Extract<MarkdownNode, { t: "code" }> }) {
  if (useContext(LookContext) === "document") {
    return (
      <div class={DOC_CODE}>
        <div class={DOC_CODE_BAR}>
          <span class="aa-md-lang">{node.lang || "code"}</span>
          <CopyButton text={node.text} />
        </div>
        <pre>
          <code>
            <CodeText node={node} />
          </code>
        </pre>
      </div>
    );
  }
  return (
    <div class={MD_CODE}>
      {node.lang ? (
        <span class="aa-md-lang tw:absolute tw:top-1.5 tw:left-2.5 tw:text-muted tw:[font:.7rem_var(--mono)]">
          {node.lang}
        </span>
      ) : null}
      <CopyButton text={node.text} />
      <pre>
        <code>
          <CodeText node={node} />
        </code>
      </pre>
    </div>
  );
}

function MarkdownBlock({ node, tight }: { node: MarkdownNode; tight: boolean }) {
  switch (node.t) {
    case "p":
      return tight ? <Inlines nodes={node.children} /> : <p>{<Inlines nodes={node.children} />}</p>;
    case "h":
      return (
        <Heading level={node.level}>
          <Inlines nodes={node.children} />
        </Heading>
      );
    case "hr":
      return <hr />;
    case "code":
      return <CodeBlock node={node} />;
    case "quote":
      return (
        <blockquote>
          <MarkdownBlocks nodes={node.children} />
        </blockquote>
      );
    case "list":
      return <List node={node} />;
    case "table":
      return <Table node={node} />;
  }
}

/** Markdown blocks in order; `tight` draws paragraphs without their spacing (a tight list's items). */
export function MarkdownBlocks({ nodes, tight = false }: { nodes: MarkdownNode[]; tight?: boolean }) {
  return (
    <>
      {nodes.map((node, index) => (
        <MarkdownBlock key={index} node={node} tight={tight} />
      ))}
    </>
  );
}

/** An answer, laid out from its markdown: inside a report (`compact`), or as the page itself (`document`). */
export function Markdown({ nodes, look = "compact" }: { nodes: MarkdownNode[]; look?: MarkdownLook }) {
  return (
    <LookContext.Provider value={look}>
      <div class={look === "document" ? DOC : MD}>
        <MarkdownBlocks nodes={nodes} />
      </div>
    </LookContext.Provider>
  );
}
