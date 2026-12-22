/**
 * Where the files go: a box for an s3:// path that says, as you type, whether it's there. A folder that exists gets a
 * tick and what's in it, a new one says what will be created (and the folder you may have meant), a bucket that isn't
 * there says so. Folders that start with what's typed are suggested: ↑ ↓ mark one, Tab or Enter fills it in.
 */

import { CircleAlert, CircleCheck, Folder, FolderPlus, Plus, Search, X } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { Destination } from "../../../api/s3arrivals";
import { destinationWords } from "../../../lib/arrivals";
import { Icon } from "../../Icon";
import { SPIN, SR } from "../../look";
import { FileIcon } from "../FileIcon";
import { useClickAway } from "../useClickAway";
import { AR_LINK } from "./look";
import type { Checked } from "./usePlan";

const DEST_BOX = [
  "aa-ar-dest tw:flex tw:items-center tw:gap-2 tw:min-h-9 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-surface tw:focus-within:border-accent tw:focus-within:[outline:2px_solid_var(--accent-soft)]",
  "tw:text-muted tw:[&.aa-tone-ok]:text-ok tw:[&.aa-tone-new]:text-ok tw:[&.aa-tone-warn]:text-warn",
  "tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-bad]:border-bad",
].join(" ");
const DEST_INPUT = [
  "tw:flex-1 tw:min-w-0 tw:h-9 tw:p-0 tw:border-0 tw:[background:none] tw:text-ink tw:[font:.85rem_var(--mono)]",
  "tw:[font-feature-settings:'calt'_0,'liga'_0] tw:[&:is(html_*):is(html_*):focus-visible]:[outline:none]",
].join(" ");
const DEST_LIST = [
  "aa-ar-suggestions tw:absolute tw:left-0 tw:right-0 tw:top-[calc(100%_+_4px)] tw:z-20 tw:m-0 tw:p-1",
  "tw:max-h-[240px] tw:overflow-auto tw:border tw:border-line-2 tw:rounded-[9px] tw:bg-surface",
  "tw:[box-shadow:0_10px_28px_rgba(43,38,34,.16)] tw:[&_button]:flex tw:[&_button]:items-center tw:[&_button]:gap-2",
  "tw:[&_button]:w-full tw:[&_button]:py-1.5 tw:[&_button]:px-2 tw:[&_button]:border-0 tw:[&_button]:rounded-md",
  "tw:[&_button]:[background:none] tw:[&_button]:text-ink tw:[&_button]:text-left tw:[&_button]:cursor-pointer",
  "tw:[&_button]:[font:.83rem_var(--mono)] tw:[&_button:hover]:bg-paper",
  "tw:[&_button[aria-selected=true]]:bg-accent-soft",
].join(" ");
const DEST_SAID = [
  "aa-ar-said tw:mt-1.5 tw:mx-0 tw:mb-0 tw:min-h-[1.5em] tw:text-[.85rem] tw:text-muted tw:[&_strong]:text-ink",
  "tw:[&_strong]:font-semibold tw:[&.aa-tone-bad_strong]:text-bad",
].join(" ");
const DEST_STEPS = [
  "aa-ar-steps tw:flex tw:flex-wrap tw:items-center tw:gap-1 tw:mt-2 tw:text-muted tw:[font:.8rem_var(--mono)]",
  "tw:[&>span]:inline-flex tw:[&>span]:items-center tw:[&>span]:gap-1 tw:[&>span]:py-0.5 tw:[&>span]:px-2",
  "tw:[&>span]:border tw:[&>span]:border-line-2 tw:[&>span]:rounded-md tw:[&>span]:bg-surface",
  "tw:[&>span]:text-ink tw:[&>.aa-new]:border-dashed tw:[&>.aa-new]:border-ok tw:[&>.aa-new]:text-ok",
  "tw:[&>.aa-missing]:border-dashed tw:[&>.aa-missing]:border-bad tw:[&>.aa-missing]:text-bad",
].join(" ");
const STATUS_ICON = 16;

interface FieldProps {
  text: string;
  onText: (text: string) => void;
  checked: Checked;
  isChecking: boolean;
}

function toneOf({ checked, isChecking }: FieldProps): string {
  if (isChecking) return "";
  if (checked.problem) return "aa-tone-bad";
  return checked.found ? `aa-tone-${destinationWords(checked.found).tone}` : "";
}

const ICON_OF_TONE: Record<string, typeof CircleCheck> = {
  "aa-tone-ok": CircleCheck,
  "aa-tone-new": FolderPlus,
  "aa-tone-warn": CircleAlert,
  "aa-tone-bad": X,
};

function Said({ checked, isChecking, onText }: FieldProps) {
  if (isChecking) return <>Looking in S3…</>;
  if (checked.problem) return <strong>{checked.problem}</strong>;
  if (!checked.found) return null;
  const words = destinationWords(checked.found);
  const meant = checked.found.meant;
  return (
    <>
      <strong>{words.lead}</strong> {words.rest}
      {meant ? (
        <>
          {" Did you mean "}
          <button type="button" class={AR_LINK} onClick={() => onText(meant)}>
            {meant}
          </button>
          ?
        </>
      ) : null}
    </>
  );
}

function Steps({ found }: { found: Destination }) {
  return (
    <div class={DEST_STEPS} aria-hidden="true">
      {found.steps.map((step, index) => {
        const isMissing = found.state === "no_bucket";
        const state = isMissing ? "aa-missing" : step.exists === false ? "aa-new" : "";
        const icon = isMissing ? X : step.exists === false ? Plus : null;
        const kind = index ? "folder" : "bucket";
        return (
          <span key={step.uri} class={state}>
            {icon ? <Icon of={icon} size={12} alone /> : <FileIcon kind={kind} size={13} />}
            {step.name}
          </span>
        );
      })}
    </div>
  );
}

function lastName(uri: string): string {
  return `${uri.replace(/\/$/, "").split("/").at(-1)}/`;
}

export function DestinationField(props: FieldProps) {
  const { text, onText, checked, isChecking } = props;
  const [isOpen, setOpen] = useState(false);
  const [marked, setMarked] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useClickAway(box, isOpen, () => setOpen(false));
  const found = checked.found;
  const suggestions = isOpen && !isChecking ? (found?.suggestions ?? []) : [];
  const tone = toneOf(props);
  const isHalfTyped = !text.endsWith("/");

  const fill = (uri: string | undefined) => {
    if (!uri) return;
    onText(uri);
    setMarked(-1);
    input.current?.focus();
  };
  const move = (step: number) => {
    setOpen(true);
    if (suggestions.length)
      setMarked((marked + step + suggestions.length + (marked < 0 && step < 0 ? 1 : 0)) % suggestions.length);
  };
  const keys = (event: KeyboardEvent) => {
    const isStepping = event.key === "ArrowDown" || event.key === "ArrowUp";
    const canTab = event.key === "Tab" && !event.shiftKey && (marked >= 0 || isHalfTyped);
    const isFilling = suggestions.length && (canTab || (event.key === "Enter" && marked >= 0));
    if (!isStepping && !isFilling) return;
    event.preventDefault();
    if (isStepping) move(event.key === "ArrowDown" ? 1 : -1);
    else fill(suggestions[Math.max(marked, 0)]);
  };

  return (
    <div>
      <div class="tw:relative" ref={box}>
        <label class={`${DEST_BOX} ${tone}`}>
          <span class={SR}>Where the files go</span>
          {isChecking ? (
            <span class={SPIN} aria-hidden="true" />
          ) : (
            <Icon of={ICON_OF_TONE[tone] ?? Folder} size={STATUS_ICON} alone />
          )}
          <input
            ref={input}
            class={DEST_INPUT}
            type="text"
            role="combobox"
            aria-expanded={suggestions.length > 0}
            aria-controls="aa-ar-suggestions"
            autocomplete="off"
            spellcheck={false}
            placeholder="s3://bucket/folder/"
            value={text}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onKeyDown={keys}
            onInput={(event) => {
              setOpen(true);
              setMarked(-1);
              onText(event.currentTarget.value);
            }}
          />
        </label>
        {suggestions.length ? (
          <div class={DEST_LIST} id="aa-ar-suggestions" role="listbox" aria-label="Folders there now">
            {suggestions.map((uri, index) => (
              <button
                key={uri}
                type="button"
                role="option"
                tabindex={-1}
                aria-selected={index === marked}
                title={uri}
                onClick={() => fill(uri)}
              >
                <FileIcon kind={/^s3:\/\/[^/]+\/?$/.test(uri) ? "bucket" : "folder"} />
                {lastName(uri)}
              </button>
            ))}
            <p class="tw:m-0 tw:pt-1.5 tw:pb-1 tw:px-2 tw:text-muted tw:text-[.76rem]">
              <Icon of={Search} size={12} />
              {marked >= 0 || isHalfTyped ? (
                <>
                  <kbd>Tab</kbd> fills in the {marked < 0 ? "first" : "marked"} one
                </>
              ) : (
                <>
                  <kbd>↑</kbd> <kbd>↓</kbd> pick one of the folders in it
                </>
              )}
            </p>
          </div>
        ) : null}
      </div>
      <p class={`${DEST_SAID} ${tone}`} role="status">
        <Said {...props} />
      </p>
      {found?.steps.length && !isChecking ? <Steps found={found} /> : null}
    </div>
  );
}
