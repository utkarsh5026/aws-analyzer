/**
 * The Chat page's Settings panel: what each question is sent with, a row per setting with its plain-English help and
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
  startValue,
  takesText,
  withValue,
} from "../../lib/settings";
import { Icon } from "../Icon";

const LONG_ROWS = 6;
const SHORT_ROWS = 3;

interface SettingsProps {
  fields: SettingField[];
  values: SettingValues;
  busy: boolean;
  onChange: (values: SettingValues) => void;
  onReset: () => void;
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
    return (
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
    <div class={`aa-setting aa-setting-${field.kind}`}>
      <div class="aa-setting-head">
        <label for={`aa-setting-${field.key}`} title={field.where}>
          {field.label}
        </label>
        {isShortName(field.key) ? <code class="aa-setting-key">{field.key}</code> : null}
        {takes ? <span class="aa-setting-takes">{takes}</span> : null}
        <button
          class="aa-setting-x"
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
      {field.doc ? <p class="aa-setting-doc">{field.doc}</p> : null}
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
    <div class="aa-setting-add">
      {common.length ? (
        <div class="aa-setting-common">
          {common.map((field) => (
            <button
              key={field.key}
              class="aa-chip"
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
      {text.trim() && !found.length ? <p class="aa-setting-doc">No setting holds those words.</p> : null}
      {found.length ? (
        <ul class="aa-setting-found">
          {found.map((field) => (
            <li key={field.key}>
              <button type="button" disabled={busy} onClick={() => add(field)}>
                <span class="aa-setting-name">{field.label}</span>
                <span class="aa-setting-group">{field.group}</span>
                <span class="aa-setting-doc">{field.doc}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The Settings panel beside the conversation. */
export function Settings({ fields, values, busy, onChange, onReset }: SettingsProps) {
  const inUse = fieldsInUse(fields, values);
  return (
    <aside class="aa-chat-settings" aria-label="Settings">
      <div class="aa-chat-settings-head">
        <h2>Settings</h2>
        <button class="aa-ghost" type="button" disabled={busy} onClick={onReset}>
          Reset
        </button>
      </div>
      <p class="aa-setting-doc">Sent with every question. Change one and ask again to see what it does.</p>
      {inUse.length ? null : <p class="aa-setting-doc">None: Bedrock's own defaults are used.</p>}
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
    </aside>
  );
}
