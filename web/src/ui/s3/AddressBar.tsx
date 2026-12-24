/**
 * The S3 browser's first line, over its files and its Analytics alike: up, the path as links (a click on its empty
 * end, or the pencil, turns it into a box to type or paste a path) with refresh at its end, which of the two to look
 * at, Upload, the line's one filled button, and a menu with what else there is to do about this folder.
 */

import {
  ArrowUp,
  ChartPie,
  Ellipsis,
  ExternalLink,
  FileArchive,
  Files,
  HeartPulse,
  Pencil,
  RotateCw,
  ShieldQuestion,
  Upload,
} from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { OpenedPath } from "../../api/types";
import { bucketPage, why403Page } from "../../lib/bucketPages";
import { browseRoute, parentUri } from "../../lib/folder";
import { analyticsRoute, type Crumb, crumbsOf } from "../../lib/s3Analytics";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { GHOST, RUN, SR } from "../look";
import { useFolderZip } from "./FolderZip";
import { useClickAway } from "./useClickAway";

const S3_PATH = [
  "aa-s3-path tw:flex-1 tw:min-w-0 tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:box-border tw:border",
  "tw:rounded-lg tw:bg-surface tw:pt-0 tw:pr-[3px] tw:pb-0 tw:pl-0 tw:border-accent",
  "tw:[outline:2px_solid_var(--accent-soft)] tw:[&_input]:flex-1 tw:[&_input]:min-w-0",
  "tw:[&_input]:h-full tw:[&_input]:py-0 tw:[&_input]:px-2.5 tw:[&_input]:border-0",
  "tw:[&_input]:[background:none] tw:[&_input]:text-ink tw:[&_input]:[font:.86rem_var(--mono)]",
  "tw:[&_input]:[font-feature-settings:'calt'_0,'liga'_0] tw:[&_input]:[outline:none]!",
].join(" ");
const S3_TRAIL = [
  "aa-s3-trail tw:[flex:0_1_auto] tw:min-w-0 tw:flex tw:justify-end tw:gap-[2px_6px] tw:overflow-hidden tw:text-muted",
  "tw:[font:.84rem_var(--mono)] tw:whitespace-nowrap tw:[&_a]:text-accent tw:[&_a]:no-underline",
  "tw:[&_a:hover]:underline tw:[&_[aria-current]]:text-ink tw:[&_[aria-current]]:font-semibold",
  "tw:[&_[aria-current]]:flex-none tw:[&_[aria-current]]:max-w-full tw:[&_[aria-current]]:overflow-hidden",
  "tw:[&_[aria-current]]:text-ellipsis",
].join(" ");
const S3_ICON = [
  "aa-s3-icon tw:justify-center tw:w-8 tw:[&:is(html_*)]:[&]:p-0 tw:[.aa-s3-panel-bar_&]:w-7",
  "tw:[.aa-s3-panel-bar_&]:h-7 tw:[.aa-s3-panel-bar_&]:p-0 tw:[.aa-s3-panel-bar_&]:inline-flex",
  "tw:[.aa-s3-panel-bar_&]:items-center tw:[.aa-s3-panel-bar_&]:justify-center",
  "tw:[.aa-s3-panel-bar_&:is(html_*)]:border-transparent tw:[.aa-s3-panel-bar_&]:[background:none]",
  "tw:[.aa-s3-panel-bar_&:hover]:border-line-2",
].join(" ");
const S3_MENU = [
  "aa-s3-menu tw:absolute tw:right-0 tw:top-[calc(100%_+_6px)] tw:z-30 tw:min-w-[220px] tw:m-0 tw:p-1.5",
  "tw:list-none tw:border tw:border-line tw:rounded-[10px] tw:bg-surface tw:[box-shadow:var(--shadow)]",
  "tw:[&_a]:flex tw:[&_a]:items-center tw:[&_a]:gap-2 tw:[&_a]:py-[7px] tw:[&_a]:px-2.5",
  "tw:[&_a]:rounded-[7px] tw:[&_a]:text-ink tw:[&_a]:no-underline tw:[&_a:hover]:bg-accent-soft",
  "tw:[&_a:hover]:text-accent tw:[&_a:focus-visible]:bg-accent-soft tw:[&_a:focus-visible]:text-accent",
  "tw:[&_button]:flex tw:[&_button]:items-center tw:[&_button]:gap-2 tw:[&_button]:w-full tw:[&_button]:py-[7px]",
  "tw:[&_button]:px-2.5 tw:[&_button]:border-0 tw:[&_button]:rounded-[7px] tw:[&_button]:[background:none]",
  "tw:[&_button_svg]:[margin-inline:.3em] tw:[&_button]:cursor-pointer tw:[&_button:hover]:bg-accent-soft tw:[&_button:hover]:text-accent",
].join(" ");
const S3_ACTIONS = ["aa-s3-actions tw:flex tw:items-center tw:gap-1.5 tw:mt-1 tw:mx-0 tw:mb-2.5 tw:text-[.84rem]"].join(
  " ",
);
const S3_ADDRESS = [
  "aa-s3-address tw:flex-1 tw:min-w-0 tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:box-border tw:border",
  "tw:border-line-2 tw:rounded-lg tw:bg-surface tw:pt-0 tw:pr-0.5 tw:pb-0 tw:pl-2.5",
  "tw:hover:border-accent",
].join(" ");
const S3_ADDRESS_END = [
  "aa-s3-address-end tw:flex-1 tw:[align-self:stretch] tw:flex tw:items-center tw:justify-end",
  "tw:min-w-8 tw:py-0 tw:px-2 tw:border-0 tw:[background:none] tw:text-muted tw:[cursor:text]",
].join(" ");
const S3_REFRESH = [
  "aa-s3-refresh tw:flex-none tw:grid tw:place-items-center tw:w-7 tw:h-7 tw:p-0 tw:border-0 tw:rounded-md",
  "tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-accent",
].join(" ");
const VIEWS = [
  "aa-s3-views tw:inline-flex tw:flex-none tw:h-8 tw:box-border tw:border tw:border-line-2 tw:rounded-lg",
  "tw:overflow-hidden tw:bg-surface tw:[&_a]:inline-flex tw:[&_a]:items-center tw:[&_a]:gap-1.5 tw:[&_a]:px-3",
  "tw:[&_a]:text-muted tw:[&_a]:no-underline tw:[&_a+a]:border-l tw:[&_a+a]:border-l-line-2",
  "tw:[&_a:hover]:text-accent tw:[&_a.aa-on]:bg-accent-soft tw:[&_a.aa-on]:text-accent-deep",
  "tw:[&_a.aa-on]:font-semibold tw:[&_a:focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_a:focus-visible]:[outline-offset:-2px]",
].join(" ");

const ZIP_SAID = [
  "aa-s3-zip-said tw:-mt-1 tw:mx-0 tw:mb-2.5 tw:text-muted tw:text-[.86rem]",
  "tw:[&.aa-bad]:text-bad",
].join(" ");

interface PathFormProps {
  uri: string;
  hrefOf: (uri: string) => string;
  onNotice: (notice: string) => void;
  onDone: () => void;
}

function PathForm({ uri, hrefOf, onNotice, onDone }: PathFormProps) {
  const [text, setText] = useState(uri || "s3://");
  const box = useRef<HTMLFormElement>(null);
  useClickAway(box, true, onDone);
  useEffect(() => {
    const input = box.current?.querySelector("input");
    input?.focus();
    input?.select();
  }, []);

  const go = async (event: Event) => {
    event.preventDefault();
    onNotice("");
    try {
      const opened = await api<OpenedPath>(`api/s3/open?${new URLSearchParams({ path: text })}`);
      onNotice(opened.notice);
      location.hash = opened.file ? browseRoute({ uri: opened.folder, file: opened.file }) : hrefOf(opened.folder);
      onDone();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <form class={S3_PATH} ref={box} onSubmit={go}>
      <label class={SR} for="aa-s3-path">
        Go to an S3 path
      </label>
      <input
        id="aa-s3-path"
        type="text"
        value={text}
        spellcheck={false}
        placeholder="s3://bucket/folder/, a bucket's name or a console link"
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit" class={GHOST}>
        Go
      </button>
    </form>
  );
}

function Trail({ crumbs, hrefOf }: { crumbs: Crumb[]; hrefOf: (uri: string) => string }) {
  return (
    <nav class={S3_TRAIL} aria-label="Where this folder is">
      {crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        return [
          index ? (
            <span key={`${crumb.uri}-sep`} aria-hidden="true">
              /
            </span>
          ) : null,
          isLast ? (
            <span key={crumb.uri} aria-current="page">
              {crumb.label}
            </span>
          ) : (
            <a key={crumb.uri} href={hrefOf(crumb.uri)}>
              {crumb.label}
            </a>
          ),
        ];
      })}
    </nav>
  );
}

interface MoreProps {
  bucket: string;
  uri: string;
  consoleUrl: string;
  onZip: () => void;
}

function MoreMenu({ bucket, uri, consoleUrl, onZip }: MoreProps) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useClickAway(box, isOpen, () => setOpen(false));
  if (!bucket && !consoleUrl) return null;
  return (
    <div class="aa-s3-more tw:relative" ref={box}>
      <button
        type="button"
        class={`${GHOST} ${S3_ICON}`}
        aria-expanded={isOpen}
        aria-label="More about this folder"
        title="Download it, the bucket's health, why S3 says Access Denied, the AWS console"
        onClick={() => setOpen(!isOpen)}
      >
        <Icon of={Ellipsis} alone />
      </button>
      {isOpen ? (
        <ul class={S3_MENU}>
          {bucket ? (
            <li>
              <button
                type="button"
                title="Everything below this folder as one .zip, at most 5,000 files and 5 GB"
                onClick={() => {
                  setOpen(false);
                  onZip();
                }}
              >
                <Icon of={FileArchive} />
                Download .zip
              </button>
            </li>
          ) : null}
          {bucket ? (
            <li>
              <a
                href={bucketPage(bucket)}
                title="This bucket's health, deleted files, uploads and plans"
                onClick={() => setOpen(false)}
              >
                <Icon of={HeartPulse} />
                Bucket health and plans
              </a>
            </li>
          ) : null}
          {bucket ? (
            <li>
              <a href={why403Page(uri)} onClick={() => setOpen(false)}>
                <Icon of={ShieldQuestion} />
                Why 403?
              </a>
            </li>
          ) : null}
          {consoleUrl ? (
            <li>
              <a href={consoleUrl} target="_blank" rel="noreferrer noopener" onClick={() => setOpen(false)}>
                <Icon of={ExternalLink} />
                AWS console
              </a>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function ViewSwitch({ uri, deep, isAnalytics }: { uri: string; deep: boolean; isAnalytics: boolean }) {
  const current = (isOn: boolean) => ({
    class: isOn ? "aa-on" : "",
    "aria-current": isOn ? ("page" as const) : undefined,
  });
  return (
    <nav class={VIEWS} aria-label="How to look at it">
      <a href={browseRoute({ uri, deep })} title="Its folders and files, one by one" {...current(!isAnalytics)}>
        <Icon of={Files} />
        Files
      </a>
      <a
        href={analyticsRoute(uri)}
        title="What takes the space, what it costs, copies, old versions and more"
        {...current(isAnalytics)}
      >
        <Icon of={ChartPie} />
        Analytics
      </a>
    </nav>
  );
}

interface AddressProps {
  uri: string;
  deep: boolean;
  isAnalytics: boolean;
  /** Where another folder opens: in the files, or on the look Analytics shows. */
  hrefOf: (uri: string) => string;
  /** The AWS console's page for this folder, '' when it isn't known. */
  consoleUrl: string;
  /** Lists the folder again; none in Analytics, where each look has its own button for that. */
  onRefresh?: () => void;
  /** Opens the upload panel; none in Analytics, which has no list to add to. */
  onUpload?: () => void;
}

export function AddressBar({ uri, deep, isAnalytics, hrefOf, consoleUrl, onRefresh, onUpload }: AddressProps) {
  const [isEditing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const bucket = /^s3:\/\/([^/]+)\//.exec(uri)?.[1] ?? "";
  useEffect(() => setEditing(false), [uri]);
  const edit = () => setEditing(true);
  const zip = useFolderZip(uri, uri.replace(/\/$/, "").split("/").at(-1) || bucket);

  return (
    <>
      <div class={S3_ACTIONS}>
        <MaybeLink
          href={uri ? hrefOf(parentUri(uri)) : ""}
          label=<Icon of={ArrowUp} alone />
          title="The folder above"
        />
        {isEditing ? (
          <PathForm uri={uri} hrefOf={hrefOf} onNotice={setNotice} onDone={() => setEditing(false)} />
        ) : (
          <div class={S3_ADDRESS}>
            <Trail crumbs={crumbsOf(uri)} hrefOf={hrefOf} />
            <button
              type="button"
              class={S3_ADDRESS_END}
              onClick={edit}
              title="Type or paste a path"
              aria-label="Type or paste a path"
            >
              <Icon of={Pencil} alone />
            </button>
            {onRefresh ? (
              <button
                type="button"
                class={S3_REFRESH}
                onClick={onRefresh}
                title="List this folder again"
                aria-label="Refresh"
              >
                <Icon of={RotateCw} alone />
              </button>
            ) : null}
          </div>
        )}
        <ViewSwitch uri={uri} deep={deep} isAnalytics={isAnalytics} />
        {onUpload ? (
          <button
            type="button"
            class={`${RUN} aa-s3-upload tw:h-8 tw:py-0! tw:px-3.5!`}
            title="Add files, folders or a zip to S3"
            onClick={onUpload}
          >
            <Icon of={Upload} />
            Upload
          </button>
        ) : null}
        <MoreMenu bucket={bucket} uri={uri} consoleUrl={consoleUrl} onZip={zip.save} />
      </div>
      {zip.said ? (
        <p class={`${ZIP_SAID}${zip.isRefused ? " aa-bad" : ""}`} role="status">
          {zip.said}
        </p>
      ) : null}
      {notice ? (
        <p class="aa-s3-notice tw:-mt-1 tw:mx-0 tw:mb-2.5 tw:text-warn tw:text-[.86rem]" role="status">
          {notice}
        </p>
      ) : null}
    </>
  );
}
