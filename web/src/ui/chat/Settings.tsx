/**
 * The Chat page's settings, in the question box's popup: what each question is sent with, a row per setting with its plain-English help and
 * a box for its value, one-click buttons for the common ones, and a search over every setting this boto3 can send
 * (the analyzer's request_schema()). The server checks and converts each value as set() does, and says what's wrong
 * before anything is sent.
 */

import { X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { SettingField } from "../../api/chat";
import {
  commonToAdd,
  fieldsInUse,
  findFields,
  type SettingValue,
  type SettingValues,
  sliderStep,
  startValue,
  takesText,
  withValue,
} from "../../lib/settings";
import { Icon } from "../Icon";
import { CHIP } from "../look";

const SETTING = [
  "aa-setting tw:flex tw:flex-col tw:gap-[5px] tw:pt-2.5 tw:px-0 tw:pb-0 tw:border-t tw:border-t-line",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:w-full",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:box-border",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:py-[5px]",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:px-2",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:border",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:border-line-2",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:rounded-md",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:bg-page",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:text-ink",
  "tw:[&_:is(input[type=text],input[type=number],select,textarea)]:text-[.86rem]",
  "tw:[&_textarea]:[resize:vertical] tw:[&_textarea]:[font:.8rem/1.5_var(--mono)]",
  "tw:[:where(&).aa-setting-boolean_input]:[align-self:flex-start]",
  "tw:[:where(&).aa-setting-boolean_input]:accent-accent",
].join(" ");
const SLIDER = [
  "aa-setting-slider tw:flex tw:items-center tw:gap-3 tw:[&_input[type=range]]:flex-1 tw:[&_input[type=range]]:min-w-0",
  "tw:[&_input[type=range]]:accent-accent tw:[&:is(html_*)_input[type=number]]:w-[5.5em]",
].join(" ");
const SETTING_HEAD = [
  "aa-setting-head tw:relative tw:flex tw:flex-wrap tw:items-baseline tw:gap-[2px_8px] tw:pr-5.5",
  "tw:[&_label]:whitespace-nowrap tw:[&:is(html_*)_label]:font-semibold",
  "tw:[&:is(html_*)_label]:text-[.86rem] tw:[&:is(html_*):is(html_*)_label]:text-ink",
].join(" ");
const SETTING_X = [
  "aa-setting-x tw:absolute tw:top-0 tw:right-0 tw:py-0 tw:px-1 tw:border-0 tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:text-bad",
].join(" ");
const SETTING_DOC = [
  "aa-setting-doc tw:m-0 tw:text-muted tw:text-[.76rem] tw:leading-[1.45]",
  "tw:[.aa-setting_&]:[display:-webkit-box] tw:[.aa-setting_&]:[-webkit-line-clamp:3]",
  "tw:[.aa-setting_&]:[-webkit-box-orient:vertical] tw:[.aa-setting_&]:overflow-hidden",
  "tw:[.aa-setting-found_&]:[grid-column:1_/_-1] tw:[.aa-setting-found_&]:[display:-webkit-box]",
  "tw:[.aa-setting-found_&]:[-webkit-line-clamp:2]",
  "tw:[.aa-setting-found_&]:[-webkit-box-orient:vertical] tw:[.aa-setting-found_&]:overflow-hidden",
].join(" ");
const SETTING_ADD = [
  "aa-setting-add tw:[&_input[type=search]]:w-full tw:[&_input[type=search]]:box-border",
  "tw:[&_input[type=search]]:py-[5px] tw:[&_input[type=search]]:px-2 tw:[&_input[type=search]]:border",
  "tw:[&_input[type=search]]:border-line-2 tw:[&_input[type=search]]:rounded-md",
  "tw:[&_input[type=search]]:bg-page tw:[&_input[type=search]]:text-ink",
  "tw:[&_input[type=search]]:text-[.86rem] tw:flex tw:flex-col tw:gap-2 tw:pt-2.5 tw:border-t",
  "tw:border-t-line",
].join(" ");
const SETTING_FOUND = [
  "aa-setting-found tw:flex tw:flex-col tw:gap-1 tw:m-0 tw:p-0 tw:list-none tw:[&_button]:grid",
  "tw:[&_button]:grid-cols-[1fr_auto] tw:[&_button]:gap-[2px_8px] tw:[&_button]:w-full",
  "tw:[&_button]:py-1.5 tw:[&_button]:px-2 tw:[&_button]:border tw:[&_button]:border-line",
  "tw:[&_button]:rounded-md tw:[&_button]:bg-paper tw:[&_button]:text-left tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:border-accent",
].join(" ");
const SETTING_GROUP = "aa-setting-group tw:[.aa-setting-found_&]:text-muted tw:[.aa-setting-found_&]:text-[.72rem]";
const CHAT_SETTINGS = "aa-chat-settings tw:flex tw:flex-col tw:gap-3 tw:p-4";

const LONG_ROWS = 6;
const SHORT_ROWS = 3;

interface SettingsProps {
  fields: SettingField[];
  values: SettingValues;
  busy: boolean;
  onChange: (values: SettingValues) => void;
}

/** Whether a setting's key is a short name set() takes ('temperature'), not a path into the request. */
function isShortName(key: string): boolean {
  return !key.includes(".");
}

function numberStep(field: SettingField): string {
  return field.kind === "integer" ? "1" : "any";
}

function Box({
  field,
  value,
  busy,
  onValue,
}: {
  field: SettingField;
  value: SettingValue;
  busy: boolean;
  onValue: (value: SettingValue) => void;
}) {
  const id = `aa-setting-${field.key}`;
  if (field.kind === "boolean") {
    return (
      <input
        id={id}
        type="checkbox"
        checked={value === true}
        disabled={busy}
        onChange={(event) => onValue(event.currentTarget.checked)}
      />
    );
  }
  const text = typeof value === "string" ? value : "";
  if (field.kind === "choice") {
    return (
      <select id={id} value={text} disabled={busy} onChange={(event) => onValue(event.currentTarget.value)}>
        {field.choices.map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    );
  }
  if (field.kind === "integer" || field.kind === "float") {
    const slider = sliderStep(field);
    const numberBox = (
      <input
        id={id}
        type="number"
        value={text}
        disabled={busy}
        step={numberStep(field)}
        min={field.low ?? undefined}
        max={field.high ?? undefined}
        onInput={(event) => onValue(event.currentTarget.value)}
      />
    );
    if (slider === null) return numberBox;
    return (
      <span class={SLIDER}>
        <input
          type="range"
          aria-label={`${field.label}, as a slider`}
          value={text}
          disabled={busy}
          step={slider}
          min={field.low ?? undefined}
          max={field.high ?? undefined}
          onInput={(event) => onValue(event.currentTarget.value)}
        />
        {numberBox}
      </span>
    );
  }
  const isLong = field.kind === "long_text" || field.kind === "json" || field.kind === "list";
  if (isLong) {
    return (
      <textarea
        id={id}
        value={text}
        disabled={busy}
        placeholder={field.placeholder}
        rows={field.kind === "long_text" ? LONG_ROWS : SHORT_ROWS}
        spellcheck={field.kind === "long_text"}
        onInput={(event) => onValue(event.currentTarget.value)}
      />
    );
  }
  return (
    <input
      id={id}
      type="text"
      value={text}
      disabled={busy}
      placeholder={field.placeholder}
      onInput={(event) => onValue(event.currentTarget.value)}
    />
  );
}

function Row({
  field,
  value,
  busy,
  onValue,
  onRemove,
}: {
  field: SettingField;
  value: SettingValue;
  busy: boolean;
  onValue: (value: SettingValue) => void;
  onRemove: () => void;
}) {
  const takes = takesText(field);
  return (
    <div class={`${SETTING} aa-setting-${field.kind}`}>
      <div class={SETTING_HEAD}>
        <label for={`aa-setting-${field.key}`} title={field.where}>
          {field.label}
        </label>
        {isShortName(field.key) ? (
          <code class="aa-setting-key tw:text-muted tw:[font:.74rem_var(--mono)]">{field.key}</code>
        ) : null}
        {takes ? <span class="aa-setting-takes tw:text-muted tw:text-[.74rem]">{takes}</span> : null}
        <button
          class={SETTING_X}
          type="button"
          disabled={busy}
          aria-label={`Stop sending ${field.label}`}
          title="Stop sending it"
          onClick={onRemove}
        >
          <Icon of={X} alone />
        </button>
      </div>
      <Box field={field} value={value} busy={busy} onValue={onValue} />
      {field.doc ? <p class={SETTING_DOC}>{field.doc}</p> : null}
    </div>
  );
}

function Adding({
  fields,
  values,
  busy,
  onAdd,
}: {
  fields: SettingField[];
  values: SettingValues;
  busy: boolean;
  onAdd: (field: SettingField) => void;
}) {
  const [text, setText] = useState("");
  const common = commonToAdd(fields, values);
  const found = findFields(fields, values, text);
  const add = (field: SettingField) => {
    onAdd(field);
    setText("");
  };
  return (
    <div class={SETTING_ADD}>
      {common.length ? (
        <div class="aa-setting-common tw:flex tw:flex-wrap tw:gap-1.5">
          {common.map((field) => (
            <button
              key={field.key}
              class={CHIP}
              type="button"
              disabled={busy}
              title={field.doc}
              onClick={() => add(field)}
            >
              + {field.label}
            </button>
          ))}
        </div>
      ) : null}
      <input
        type="search"
        aria-label="Find a setting"
        placeholder={`Find any of ${fields.length} settings…`}
        value={text}
        disabled={busy}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !found[0]) return;
          event.preventDefault();
          add(found[0]);
        }}
      />
      {text.trim() && !found.length ? <p class={SETTING_DOC}>No setting holds those words.</p> : null}
      {found.length ? (
        <ul class={SETTING_FOUND}>
          {found.map((field) => (
            <li key={field.key}>
              <button type="button" disabled={busy} onClick={() => add(field)}>
                <span class="aa-setting-name tw:[.aa-setting-found_&]:[font:600_.8rem_var(--mono)]">{field.label}</span>
                <span class={SETTING_GROUP}>{field.group}</span>
                <span class={SETTING_DOC}>{field.doc}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** What the settings popup holds. */
export function Settings({ fields, values, busy, onChange }: SettingsProps) {
  const inUse = fieldsInUse(fields, values);
  return (
    <div class={CHAT_SETTINGS}>
      <p class={SETTING_DOC}>Sent with every question. Change one and ask again to see what it does.</p>
      {inUse.length ? null : <p class={SETTING_DOC}>None: Bedrock's own defaults are used.</p>}
      {inUse.map((field) => (
        <Row
          key={field.key}
          field={field}
          value={values[field.key] ?? ""}
          busy={busy}
          onValue={(value) => onChange(withValue(values, field.key, value))}
          onRemove={() => onChange(withValue(values, field.key, null))}
        />
      ))}
      <Adding
        fields={fields}
        values={values}
        busy={busy}
        onAdd={(field) => onChange(withValue(values, field.key, startValue(field)))}
      />
    </div>
  );
}
