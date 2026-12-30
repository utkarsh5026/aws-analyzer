/**
 * The Changes tab of a Lambda function's page (server/lambda_changes.py): what differs between two of its versions,
 * $LATEST against the newest published one with different code unless the address says otherwise (old=, new=). The
 * verdict first, then the versions on a rail with the two compared joined (a click compares one with the version before
 * it), the counts, what to check beside the settings, libraries and AWS calls that changed, and each changed file line by
 * line (file= in the address).
 */

import { ArrowRight, FileCode, FileMinus, FilePlus, type LucideIcon, RotateCw } from "lucide-preact";
import type { ChangesPage, FileChange, LibraryChange, NewCall, SettingRow, VersionStop } from "../../api/changes";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { Commands } from "../../blocks/Findings";
import { cliCommands } from "../../blocks/findingParts";
import type { Action } from "../../blocks/types";
import { changedAgo } from "../../lib/ago";
import { changesAddress, changesRoute, isBetween, LATEST, railStops, shownFile, stopName } from "../../lib/changes";
import { type MenuOption, oneGroup, plainOption, withPicked } from "../../lib/menu";
import { actionLabel, overviewActionRoute } from "../../lib/overview";
import { ERRORS_TAB, functionPage, pageForAction } from "../../lib/pages";
import { Icon } from "../Icon";
import { GHOST, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { OptionMenu } from "../OptionMenu";
import { Counted, Fixes, STRIP, Stat, type VerdictLink, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { codeRoute } from "./codeLinks";
import { DiffView } from "./DiffView";

const RAIL = "aa-ch-rail tw:grid tw:grid-flow-col tw:auto-cols-fr tw:m-0 tw:p-0 tw:list-none";
const STOP = [
  "aa-ch-stop tw:relative tw:min-w-0 tw:before:[content:''] tw:before:absolute tw:before:top-[13px]",
  "tw:before:left-0 tw:before:w-full tw:before:-translate-x-1/2 tw:before:h-0.5 tw:before:bg-line-2",
  "tw:first:before:hidden tw:[&.aa-joined]:before:bg-accent tw:[&.aa-joined]:before:h-[3px]",
].join(" ");
const STOP_FACE = [
  "tw:relative tw:z-1 tw:grid tw:justify-items-center tw:gap-0.5 tw:w-full tw:px-1 tw:pt-1.5 tw:pb-1 tw:text-center",
  "tw:text-[.8rem] tw:text-ink! tw:no-underline tw:rounded-lg tw:hover:bg-paper",
].join(" ");
const DOT = [
  "aa-ch-dot tw:w-4 tw:h-4 tw:rounded-full tw:border-2 tw:border-line-2 tw:bg-paper-2",
  "tw:[&.aa-same]:bg-surface tw:[&.aa-same]:border-dashed tw:[&.aa-end]:border-accent tw:[&.aa-end]:bg-accent",
].join(" ");
const COLUMNS = "tw:grid tw:grid-cols-[minmax(0,1fr)_360px] tw:gap-5 tw:items-start";
const SIDE = `aa-ch-side ${OV_ENTER} tw:flex tw:flex-col tw:gap-3.5`;
const SWAPS = "aa-ch-swaps tw:grid tw:gap-2.5 tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]";
const SWAP = [
  "tw:flex tw:flex-wrap tw:items-center tw:gap-x-1.5 tw:mt-0.5 tw:font-mono tw:text-[.8rem]",
  "tw:[overflow-wrap:anywhere] tw:[&_svg]:text-muted tw:[&_svg]:flex-none",
].join(" ");
const FILES = [
  `${OV_ENTER} aa-ch-files tw:grid tw:grid-cols-[250px_minmax(0,1fr)] tw:bg-surface tw:border tw:border-line`,
  "tw:rounded-xl tw:overflow-hidden",
].join(" ");
const FILE_LIST = "tw:m-0 tw:p-1.5 tw:list-none tw:border-r tw:border-line tw:max-h-[70vh] tw:overflow-auto";
const FILE = [
  "aa-ch-file tw:grid tw:grid-cols-[16px_minmax(0,1fr)_auto] tw:gap-x-2 tw:items-center tw:py-1.5 tw:px-2 tw:rounded-md",
  "tw:text-[.8rem] tw:text-ink! tw:no-underline tw:hover:bg-paper tw:[&.aa-on]:bg-paper-2 tw:[&_svg]:text-muted",
].join(" ");
const FILE_HEAD = [
  "aa-ch-file-head tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-3 tw:py-2.5 tw:px-3.5 tw:border-b tw:border-line",
  "tw:text-[.84rem] tw:[&_h2]:m-0 tw:[&_h2]:font-mono tw:[&_h2]:text-[.86rem] tw:[&_h2]:font-semibold",
  "tw:[&_a]:ml-auto",
].join(" ");
const FILE_ICONS: Record<string, LucideIcon> = { added: FilePlus, removed: FileMinus, changed: FileCode };
const FILE_WORDS: Record<string, string> = { added: "new", removed: "removed", changed: "" };

interface Shown {
  page: ChangesPage;
  name: string;
  args: Record<string, string>;
}

function versionWords(stop: VersionStop): string {
  return stop.ref === LATEST ? LATEST : `Version ${stop.ref}`;
}

function versionOption(stop: VersionStop): MenuOption {
  const isLatest = stop.ref === LATEST;
  const same = stop.same_code ? "Same code as the one before" : "";
  const note = [stop.description || (isLatest ? "The code now" : ""), same].filter(Boolean).join(" · ");
  return { ...plainOption(stop.ref, versionWords(stop), changedAgo(stop.changed)), note };
}

/** The versions to compare, newest first as the server lists them, each with what it was for and when it came. */
function VersionPick(props: { label: string; picked: string; page: ChangesPage; onPick: (ref: string) => void }) {
  const { label, picked, page, onPick } = props;
  const groups = withPicked(oneGroup(page.versions.map(versionOption)), picked);
  const unpicked = picked ? [] : oneGroup([plainOption("", "Pick a version")]);
  return <OptionMenu label={label} value={picked} groups={[...unpicked, ...groups]} onPick={onPick} />;
}

function Picks({ page, name }: { page: ChangesPage; name: string }) {
  if (page.versions.length < 2) return null;
  const go = (old: string, after: string) => {
    location.hash = changesRoute(name, { old, new: after });
  };
  const before = page.old?.ref ?? "";
  return (
    <span class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-[.86rem] tw:text-muted">
      Compare
      <VersionPick label="The older version" picked={before} page={page} onPick={(ref) => go(ref, page.new.ref)} />
      with
      <VersionPick label="The newer version" picked={page.new.ref} page={page} onPick={(ref) => go(before, ref)} />
    </span>
  );
}

/** The words under a version's name: its description, else that nothing in its code changed, else its age. */
function stopNote(stop: VersionStop): string {
  if (stop.description) return stop.description;
  if (stop.same_code) return "same code";
  return changedAgo(stop.changed) || (stop.ref === LATEST ? "the code now" : "");
}

function stopTitle(stop: VersionStop): string {
  const same = stop.same_code ? " Its code is the same as the version before it." : "";
  const said = stop.description ? `: ${stop.description}` : "";
  return `${versionWords(stop)}${said}.${same} Compare it with the version before it.`;
}

function Rail({ page, name }: { page: ChangesPage; name: string }) {
  const stops = railStops(page);
  if (stops.length < 2) return null;
  const older = page.versions.length - stops.length;
  const ends = new Set([page.old?.ref, page.new.ref]);
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Its versions">
      <div class={OV_PANEL_HEAD}>
        <h2>Its versions</h2>
        <span>{older > 0 ? `and ${older.toLocaleString("en-US")} older, in the lists above` : "oldest first"}</span>
      </div>
      <ol class={RAIL}>
        {stops.map((stop, index) => {
          const isJoined = isBetween(stops, page, index) && index > 0 && isBetween(stops, page, index - 1);
          const isEnd = ends.has(stop.ref);
          return (
            <li key={stop.ref} class={`${STOP}${isJoined ? " aa-joined" : ""}`}>
              <a
                class={STOP_FACE}
                href={changesRoute(name, { new: stop.ref })}
                title={stopTitle(stop)}
                aria-current={isEnd ? "true" : undefined}
              >
                <span class={`${DOT}${isEnd ? " aa-end" : stop.same_code ? " aa-same" : ""}`} />
                <span class={isEnd ? "tw:font-semibold" : ""}>{stopName(stop.ref)}</span>
                <span class="tw:max-w-full tw:truncate tw:text-muted tw:text-[.74rem]">{stopNote(stop)}</span>
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Lines({ added, removed }: { added: number; removed: number }) {
  return (
    <span class="tw:whitespace-nowrap tw:[font-variant-numeric:tabular-nums]">
      <span class="tw:text-ok">{`+${added.toLocaleString("en-US")}`}</span>{" "}
      <span class="tw:text-bad">{`−${removed.toLocaleString("en-US")}`}</span>
    </span>
  );
}

function Strip({ page }: { page: ChangesPage }) {
  const isBreaking = page.settings.some((row) => row.tone);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
      {page.is_code_compared ? (
        <>
          <Stat label="Its files that changed">
            <dd>
              <Counted value={page.files.length} format={whole} />
              {page.unchanged_files ? <small>{`of ${whole(page.files.length + page.unchanged_files)}`}</small> : null}
            </dd>
          </Stat>
          <Stat label="Lines">
            <dd>
              <Lines added={page.added} removed={page.removed} />
            </dd>
          </Stat>
          <Stat label="Libraries">
            <dd>
              <Counted value={page.libraries.length} format={whole} />
            </dd>
          </Stat>
          <Stat label="New AWS calls">
            <dd>
              <Counted value={page.calls.length} format={whole} />
            </dd>
          </Stat>
        </>
      ) : null}
      <Stat label="Settings" tone={isBreaking ? "bad" : ""}>
        <dd>
          <Counted value={page.settings.length} format={whole} />
        </dd>
      </Stat>
    </dl>
  );
}

function Swap({ before, after, tone = "" }: { before: string; after: string; tone?: string }) {
  return (
    <span class={SWAP}>
      <span class="tw:text-muted">{before}</span>
      <Icon of={ArrowRight} size={12} />
      <span class={tone === "bad" ? "tw:text-bad tw:font-semibold" : "tw:font-semibold"}>{after}</span>
    </span>
  );
}

function SettingsPanel({ rows }: { rows: SettingRow[] }) {
  if (!rows.length) return null;
  return (
    <section class={OV_PANEL} aria-label="Settings that changed">
      <div class={OV_PANEL_HEAD}>
        <h2>Settings</h2>
      </div>
      <ul class={SWAPS}>
        {rows.map((row) => (
          <li key={row.setting}>
            {row.is_env ? (
              <span>
                Environment variable <code class="tw:font-mono tw:text-[.78rem]">{row.setting}</code>
              </span>
            ) : (
              row.setting
            )}
            <Swap before={row.old} after={row.new} tone={row.tone} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function LibrariesPanel({ libraries }: { libraries: LibraryChange[] }) {
  if (!libraries.length) return null;
  return (
    <section class={OV_PANEL} aria-label="Libraries that changed">
      <div class={OV_PANEL_HEAD}>
        <h2>Libraries packed with it</h2>
      </div>
      <ul class={`${SWAPS} tw:max-h-[300px] tw:overflow-auto`}>
        {libraries.map((library) => (
          <li key={library.name}>
            {library.name}
            <Swap before={library.old ?? "not there"} after={library.new ?? "removed"} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function CallsPanel({ page, name }: { page: ChangesPage; name: string }) {
  if (!page.calls.length) return null;
  const opens = (call: NewCall) => changesRoute(name, { old: page.old?.ref ?? "", new: page.new.ref, file: call.file });
  return (
    <section class={OV_PANEL} aria-label="New AWS calls">
      <div class={OV_PANEL_HEAD}>
        <h2>New AWS calls</h2>
        <span>and what its role needs</span>
      </div>
      <ul class={SWAPS}>
        {page.calls.map((call) => (
          <li key={`${call.label}|${call.file}`}>
            <span class="tw:flex tw:justify-between tw:gap-2">
              {call.label}
              <a class="tw:font-mono tw:text-[.76rem]" href={opens(call)}>{`${call.file}:${call.line}`}</a>
            </span>
            <code class="tw:font-mono tw:text-[.78rem] tw:text-muted">{call.permission}</code>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FileLink({ file, href, isOn }: { file: FileChange; href: string; isOn: boolean }) {
  return (
    <li>
      <a
        class={`${FILE}${isOn ? " aa-on" : ""}`}
        href={href}
        title={file.path}
        aria-current={isOn ? "true" : undefined}
      >
        <Icon of={FILE_ICONS[file.status] ?? FileCode} size={14} />
        <span class="tw:truncate tw:font-mono tw:text-[.78rem]">{file.path}</span>
        <span class="tw:text-[.74rem]">
          {file.lines.length ? <Lines added={file.added} removed={file.removed} /> : FILE_WORDS[file.status]}
        </span>
      </a>
    </li>
  );
}

function OpenInCode({ file, page, name }: { file: FileChange; page: ChangesPage; name: string }) {
  const isThereNow = page.new.ref === LATEST && file.status !== "removed" && Boolean(file.lines.length);
  if (!isThereNow) return null;
  return <a href={codeRoute(name, {}, { file: file.path })}>Open in Code</a>;
}

function Files({ page, name, args }: Shown) {
  const shown = shownFile(page.files, args.file || page.first_file);
  if (!shown) return null;
  const routeOf = (file: FileChange) =>
    changesRoute(name, { old: args.old ?? "", new: args.new ?? "", file: file.path });
  const within = shown.definitions.length ? `in ${shown.definitions.join(", ")}` : "";
  return (
    <section class={FILES} style={{ "--aa-step": 4 }} aria-label="Its files that changed">
      <ul class={FILE_LIST}>
        {page.files.map((file) => (
          <FileLink key={file.path} file={file} href={routeOf(file)} isOn={file === shown} />
        ))}
      </ul>
      <div class="tw:min-w-0">
        <div class={FILE_HEAD}>
          <h2>{shown.path}</h2>
          <span class="tw:text-muted">{[FILE_WORDS[shown.status], within].filter(Boolean).join(" · ")}</span>
          <OpenInCode file={shown} page={page} name={name} />
        </div>
        <DiffView key={shown.path} file={shown} calls={page.calls} />
      </div>
    </section>
  );
}

function verdictLinks(page: ChangesPage, name: string): VerdictLink[] {
  return [{ label: "Errors by cause", href: functionPage(name, ERRORS_TAB), isPrimary: page.verdict.tone === "bad" }];
}

/** Nothing published to compare with: why, and the command that keeps a copy of each deploy from now on. */
function NothingBefore({ page }: { page: ChangesPage }) {
  const commands = page.findings.flatMap(cliCommands);
  if (!commands.length) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="How to compare from now on">
      <div class={OV_PANEL_HEAD}>
        <h2>Keep a copy of each deploy from now on</h2>
      </div>
      <p class={`${QUIET} tw:mt-0`}>
        Publish a version after each deploy, and this tab shows what the next one changes. SAM's AutoPublishAlias and
        CDK's currentVersion do it for you.
      </p>
      <Commands actions={commands} />
    </section>
  );
}

function Body({ page, name, args, offered }: Shown & { offered: Set<string> }) {
  if (!page.old) {
    return (
      <>
        <VerdictPanel verdict={page.verdict} links={[]} />
        <Rail page={page} name={name} />
        <NothingBefore page={page} />
      </>
    );
  }
  const hasSide = page.settings.length > 0 || page.libraries.length > 0 || page.calls.length > 0;
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={verdictLinks(page, name)} findings={page.findings} />
      <Rail page={page} name={name} />
      <Strip page={page} />
      <div class={hasSide ? COLUMNS : ""}>
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing in the change stands out."
          pageFor={(action) => pageForAction(name, action)}
          labelFor={(action) => actionLabel(name, action)}
          offered={offered}
        />
        {hasSide ? (
          <div class={SIDE} style={{ "--aa-step": 3 }}>
            <CallsPanel page={page} name={name} />
            <SettingsPanel rows={page.settings} />
            <LibrariesPanel libraries={page.libraries} />
          </div>
        ) : null}
      </div>
      <Files page={page} name={name} args={args} />
    </>
  );
}

/** The Changes tab of `name`'s page, on the versions and file its address names. */
export function ChangesTab({ service, name, args }: { service: Service; name: string; args: Record<string, string> }) {
  const read = useRead<ChangesPage>(changesAddress(name, args));
  const page = read.data;
  const offered = new Set(service.commands.map((command) => command.name));
  const actions = {
    offered,
    run: (action: Action) => {
      const route = overviewActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  return (
    <ActionsContext.Provider value={actions}>
      <div class={OV}>
        <div class="aa-ch-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          {page ? <Picks page={page} name={name} /> : null}
          <button type="button" class={`${GHOST} tw:ml-auto!`} disabled={read.reading} onClick={read.readAgain}>
            <Icon of={RotateCw} />
            {read.reading ? "Reading…" : "Read again"}
          </button>
        </div>
        {read.error ? <Trouble>{`Couldn't compare its versions: ${read.error}`}</Trouble> : null}
        {read.error && (args.old || args.new) ? (
          <p class={QUIET}>
            <a href={changesRoute(name, {})}>Compare the code now with the version before it</a>
          </p>
        ) : null}
        {!page && read.reading ? (
          <Waiting service="lambda_functions">Downloading both versions' code and comparing them…</Waiting>
        ) : null}
        {page ? <Body page={page} name={name} args={args} offered={offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
