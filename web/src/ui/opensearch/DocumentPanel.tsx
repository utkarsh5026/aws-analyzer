/**
 * One document whole, beside the list: its text, where it came from, its vectors (their size, length and first numbers,
 * never the thousand of them), every other field as a tree, and the documents nearest to it a click away. Esc or the
 * close button closes it.
 */

import { Radar, X } from "lucide-preact";
import type { DocumentPage } from "../../api/opensearch";
import { CopyButton } from "../../blocks/actions";
import { safeHref } from "../../blocks/bedrockParts";
import { JsonTree } from "../../blocks/JsonTree";
import { documentAddress, numberWords, searchPage } from "../../lib/storePage";
import { Icon } from "../Icon";
import { GHOST, OV_PANEL, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";

const OPEN_LEVELS = 2;
const PANEL = [
  "aa-os-document tw:sticky tw:top-[calc(var(--bar)_+_52px)] tw:flex tw:flex-col tw:gap-3 tw:min-w-0",
  "tw:max-h-[calc(100vh_-_var(--bar)_-_72px)] tw:overflow-y-auto",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.7,.2,1)_both]",
].join(" ");
const PART = "tw:m-0 tw:mb-1 tw:text-[.78rem] tw:font-semibold tw:text-muted";

type TreeValue = Parameters<typeof JsonTree>[0]["value"];

interface DocumentPanelProps {
  name: string;
  index: string;
  id: string;
  /** The vector field a search like it would use, '' when the index has none. */
  canSearch: string;
  onClose: () => void;
}

function Source({ source }: { source: string }) {
  if (!source) return null;
  const href = safeHref(source);
  return (
    <p class="aa-os-source tw:flex tw:items-start tw:gap-2 tw:m-0 tw:text-[.82rem] tw:[overflow-wrap:anywhere]">
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {source}
        </a>
      ) : (
        <code>{source}</code>
      )}
      <span class="tw:shrink-0 tw:ml-auto tw:whitespace-nowrap">
        <CopyButton text={source} label="Copy" />
      </span>
    </p>
  );
}

function Vectors({ page }: { page: DocumentPage }) {
  if (!page.vectors.length) return <p class={QUIET}>No vector came back with it.</p>;
  return (
    <ul class="tw:m-0 tw:p-0 tw:list-none tw:text-[.82rem]">
      {page.vectors.map((vector, at) => (
        <li key={`${vector.field}-${at}`}>
          <strong>{`${vector.field}: ${vector.dimensions.toLocaleString("en-US")} dimensions, length ${numberWords(vector.length)}`}</strong>
          <code class="tw:block tw:text-muted tw:[overflow-wrap:anywhere]">
            {`[${vector.starts.map((value) => value?.toPrecision(3) ?? "null").join(", ")}, …]`}
          </code>
        </li>
      ))}
    </ul>
  );
}

function Whole({ page }: { page: DocumentPage }) {
  return (
    <>
      <Source source={page.source} />
      {page.text ? (
        <div>
          <h3 class={PART}>Text</h3>
          <p class="aa-os-text tw:m-0 tw:text-[.88rem] tw:leading-[1.6] tw:whitespace-pre-line tw:[overflow-wrap:anywhere]">
            {page.text}
          </p>
        </div>
      ) : null}
      <div>
        <h3 class={PART}>Vector</h3>
        <Vectors page={page} />
      </div>
      <div>
        <h3 class={PART}>Fields</h3>
        <JsonTree value={page.fields as TreeValue} openLevels={OPEN_LEVELS} />
      </div>
    </>
  );
}

/** The document with this ID, read whole when it's opened. */
export function DocumentPanel({ name, index, id, canSearch, onClose }: DocumentPanelProps) {
  const { data: page, error } = useRead<DocumentPage>(documentAddress(name, index, id));
  useEscape(onClose);
  return (
    <aside class={`${OV_PANEL} ${PANEL}`} aria-label="Document">
      <div class="tw:flex tw:items-center tw:gap-2">
        <h2 class="tw:m-0 tw:text-[.95rem] tw:font-semibold tw:[overflow-wrap:anywhere]">{id}</h2>
        <button type="button" class={`${GHOST} tw:ml-auto`} aria-label="Close the document" onClick={onClose}>
          <Icon of={X} alone />
        </button>
      </div>
      {error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {!page && !error ? <p class={QUIET}>Reading the document…</p> : null}
      {page ? (
        <>
          {canSearch && page.vectors.length ? (
            <a class={`${GHOST} tw:self-start`} href={searchPage(name, index, { like: id })}>
              <Icon of={Radar} />
              Nearest documents
            </a>
          ) : null}
          <Whole page={page} />
        </>
      ) : null}
    </aside>
  );
}
