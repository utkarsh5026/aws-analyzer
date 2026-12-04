/**
 * An answer's markdown drawn from the tree the server parsed it into (_bedrock/markdown.py's _MarkdownTree), so the
 * page never parses a model's text: paragraphs, headings, lists, quotes, code with a copy button, tables, bold,
 * italic, code and links, the cited runs shaded and each [n] after its span. Every piece is text (JSX escapes it),
 * and a link opens only http(s) and mailto addresses.
 */

import { type ComponentChildren, createContext } from "preact";
import { useContext } from "preact/hooks";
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

/**
 * How an answer's [n] markers are drawn, where a page has something to link them to (the agent's page: the tool call
 * each cites); null draws them as plain superscripts.
 */
export const MarkContext = createContext<((text: string) => ComponentChildren) | null>(null);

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
  if (node.t === "text") return node.cited ? <span class={MD_CITED}>{node.text}</span> : <>{node.text}</>;
  if (node.t === "mark") return <Mark text={node.text} />;
  if (node.t === "br") return <br />;
  const children = <Inlines nodes={node.children} />;
  if (node.t !== "a") return <Wrapped node={node}>{children}</Wrapped>;
  const href = safeHref(node.href);
  if (!href) return children;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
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

function Heading({ level, children }: { level: number; children: ComponentChildren }) {
  if (level <= 2) return <h3>{children}</h3>;
  if (level === 3) return <h4>{children}</h4>;
  return <h5>{children}</h5>;
}

function Table({ node }: { node: Extract<MarkdownNode, { t: "table" }> }) {
  const align = (column: number) => (node.aligns[column] ? `aa-md-${node.aligns[column]}` : undefined);
  return (
    <div class={MD_TABLE}>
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

function CodeBlock({ node }: { node: Extract<MarkdownNode, { t: "code" }> }) {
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
          <Inlines nodes={node.children} />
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

/** An answer, laid out from its markdown. */
export function Markdown({ nodes }: { nodes: MarkdownNode[] }) {
  return (
    <div class={MD}>
      <MarkdownBlocks nodes={nodes} />
    </div>
  );
}
