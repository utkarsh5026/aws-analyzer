/**
 * One S3 file in a tab of its own (`#/s3/@file/demo-lake/curated/customers.csv`): the path to it, its name, size and
 * age, and the same looks as the panel beside the list, with the whole page to show them in. The look is in the
 * address, so a reload and a bookmark keep it. The file is looked up in S3 by its name, so one that's gone says so;
 * when S3 won't list its folder, the path alone is enough to read it.
 */

import { FolderOpen } from "lucide-preact";
import type { BrowsedEntry, LookedUp, Service } from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import { kindOf } from "../../lib/fileKinds";
import { type FileLook, filePage, foldersAbove, lookOfPage, uriOfPage } from "../../lib/filePage";
import { browseRoute, fileFromUri, parentUri } from "../../lib/folder";
import type { Route } from "../../lib/route";
import { Icon } from "../Icon";
import { CRUMBS, GHOST, HEAD, PAGETITLE, QUIET } from "../look";
import { Nothing } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { FileIcon } from "./FileIcon";
import { FileLooks } from "./FileLooks";
import { useFileFacts } from "./FilePanel";

/** --aa-pv-tall is how tall a preview may be drawn: what the header and the strip leave of the window. */
const FILE_PAGE = [
  "aa-s3-file tw:[container:aa-s3-panel_/_inline-size] tw:flex tw:flex-col tw:gap-3 tw:mt-3 tw:min-w-0",
  "tw:[--aa-pv-tall:max(420px,calc(100vh_-_285px))]",
].join(" ");
const FILE_TITLE = "aa-s3-file-title tw:min-w-0 tw:[overflow-wrap:anywhere]";
const TITLE_ICON_SIZE = 26;

function lookUpAddress(entry: BrowsedEntry): string | null {
  const isSearchable = entry.name !== "" && entry.name === entry.name.trim();
  if (!isSearchable) return null;
  return `api/s3/lookup?${new URLSearchParams({ uri: parentUri(entry.uri), text: entry.name })}`;
}

/** The file as S3 lists it, as its path says it when S3 can't be asked, or null when S3 has no such file. */
function fileIn(looked: LookedUp | null, fromPath: BrowsedEntry): BrowsedEntry | null {
  if (!looked?.asked) return fromPath;
  return looked.entries.find((entry) => entry.kind === "file" && entry.key === fromPath.key) ?? null;
}

function Crumbs({ uri }: { uri: string }) {
  return (
    <nav class={CRUMBS} aria-label="The folders it is in">
      <a href={browseRoute({})}>All buckets</a>
      {foldersAbove(uri).map((step) => (
        <span key={step.uri}>
          {" / "}
          <a href={browseRoute({ uri: step.uri })}>{step.label}</a>
        </span>
      ))}
    </nav>
  );
}

function Header({ entry }: { entry: BrowsedEntry }) {
  const facts = useFileFacts(entry);
  return (
    <header class={`${HEAD} aa-pagehead`}>
      <Crumbs uri={entry.uri} />
      <h1 class={PAGETITLE}>
        <FileIcon kind={kindOf(entry)} size={TITLE_ICON_SIZE} />
        <code class={FILE_TITLE}>{entry.name}</code>
        {facts ? <span class={`${QUIET} tw:text-[.88rem] tw:font-normal`}>{facts}</span> : null}
        <span class="tw:ml-auto tw:flex tw:gap-2 tw:text-[.84rem] tw:font-normal">
          <CopyButton text={entry.uri} label="Copy S3 path" />
          <a class={GHOST} href={browseRoute({ uri: parentUri(entry.uri), file: entry.uri })}>
            <Icon of={FolderOpen} />
            Show in its folder
          </a>
        </span>
      </h1>
    </header>
  );
}

export function FilePage({ service, route }: { service: Service; route: Route }) {
  const uri = uriOfPage(route.name);
  const fromPath = fileFromUri(uri);
  const address = lookUpAddress(fromPath);
  const { data, error, readAgain } = useRead<LookedUp>(address);
  const isWaiting = Boolean(address) && !data && !error;
  const entry = fileIn(data, fromPath);
  const show = (look: FileLook) => {
    location.hash = filePage(uri, look);
  };

  return (
    <>
      <Header entry={entry ?? fromPath} />
      {isWaiting ? (
        <div role="status">
          <Waiting service="s3">{`Finding ${fromPath.name}…`}</Waiting>
        </div>
      ) : null}
      {!isWaiting && !entry ? (
        <Nothing mood="puzzled">{`There's no ${fromPath.name} in this folder now: it was moved, renamed or deleted.`}</Nothing>
      ) : null}
      {!isWaiting && entry ? (
        <section class={FILE_PAGE} aria-label={`The file ${entry.name}`}>
          <FileLooks
            key={uri}
            entry={entry}
            service={service}
            look={lookOfPage(route.args)}
            onLook={show}
            onReadAgain={readAgain}
          />
        </section>
      ) : null}
    </>
  );
}
