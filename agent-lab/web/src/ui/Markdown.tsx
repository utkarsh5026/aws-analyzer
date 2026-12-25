import type { ComponentChildren } from "preact";
import type { Block, Inline } from "../api";

function InlineNode({ node }: { node: Inline }) {
  if (node.t === "br") return <br />;
  if ("text" in node) {
    if (node.t === "text") return <>{node.text}</>;
    return (
      <sup class="citation" data-citation title="The tool call this came from">
        {node.text.replace(/[[\]]/g, "")}
      </sup>
    );
  }
  const inside = <Inlines nodes={node.children} />;
  switch (node.t) {
    case "code":
      return <code>{inside}</code>;
    case "em":
      return <em>{inside}</em>;
    case "del":
      return <del>{inside}</del>;
    case "strong":
      return <strong>{inside}</strong>;
    case "strongem":
      return (
        <strong>
          <em>{inside}</em>
        </strong>
      );
    default:
      return inside;
  }
}

function each<T>(nodes: T[], draw: (node: T) => ComponentChildren) {
  return nodes.map((node, place) => <Piece key={place}>{draw(node)}</Piece>);
}

function Piece({ children }: { children: ComponentChildren }) {
  return <>{children}</>;
}

function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {each(nodes, (node) => (
        <InlineNode node={node} />
      ))}
    </>
  );
}

function Items({ items }: { items: Block[][] }) {
  return (
    <>
      {each(items, (item) => (
        <li>
          <Markdown nodes={item} />
        </li>
      ))}
    </>
  );
}

function Table({ header, rows }: { header: Inline[][]; rows: Inline[][][] }) {
  return (
    <div class="table-box">
      <table>
        <thead>
          <tr>
            {each(header, (cell) => (
              <th>
                <Inlines nodes={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {each(rows, (row) => (
            <tr>
              {each(row, (cell) => (
                <td>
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

function BlockNode({ node }: { node: Block }) {
  switch (node.t) {
    case "p":
      return (
        <p>
          <Inlines nodes={node.children} />
        </p>
      );
    case "h":
      return (
        <h4>
          <Inlines nodes={node.children} />
        </h4>
      );
    case "hr":
      return <hr />;
    case "code":
      return <pre>{node.text}</pre>;
    case "quote":
      return (
        <blockquote>
          <Markdown nodes={node.children} />
        </blockquote>
      );
    case "list":
      return node.ordered ? (
        <ol start={node.start}>
          <Items items={node.items} />
        </ol>
      ) : (
        <ul>
          <Items items={node.items} />
        </ul>
      );
    case "table":
      return <Table header={node.header} rows={node.rows} />;
  }
}

/** An answer's markdown, already read into nodes by the server; links are shown as their words. */
export function Markdown({ nodes }: { nodes: Block[] }) {
  return (
    <>
      {each(nodes, (node) => (
        <BlockNode node={node} />
      ))}
    </>
  );
}
