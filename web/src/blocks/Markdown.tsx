/**
 * An answer's markdown drawn from the tree the server parsed it into (_bedrock/markdown.py's _MarkdownTree), so the
 * page never parses a model's text: paragraphs, headings, lists, quotes, code with a copy button, tables, bold,
 * italic, code and links, the cited runs shaded and each [n] after its span. Every piece is text (JSX escapes it),
 * and a link opens only http(s) and mailto addresses.
 */

import type { ComponentChildren } from "preact";
import { CopyButton } from "./actions";
import { safeHref } from "./bedrockParts";
import type { InlineNode, MarkdownNode } from "./bedrockTypes";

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
  if (node.t === "text") return node.cited ? <span class="aa-md-cited">{node.text}</span> : <>{node.text}</>;
  if (node.t === "mark") return <sup class="aa-md-mark">{node.text}</sup>;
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
    <div class="aa-md-table">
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
    <div class="aa-md-code">
      {node.lang ? <span class="aa-md-lang">{node.lang}</span> : null}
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
    <div class="aa-md">
      <MarkdownBlocks nodes={nodes} />
    </div>
  );
}
