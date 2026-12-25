/**
 * Saved sets of watched things ("Checkout", "Nightly ETL"): the button that names the open one, and its box, where one
 * is opened, deleted or saved from the wall. Opening one that would drop something kept in no set asks first.
 */

import { Check, Layers, Save, Trash2 } from "lucide-preact";
import { useState } from "preact/hooks";
import type { WatchSet } from "../../api/watch";
import { lossWords, openSetOf, setNamed } from "../../lib/watchSets";
import { forgetSet, openSet, saveSet, wall } from "../../watch";
import { Popup } from "../chat/Popup";
import { Icon } from "../Icon";
import { GHOST, RUN } from "../look";

const LONGEST_NAME = 40;
const BOX = "aa-sets-box tw:top-full tw:right-0 tw:mt-1.5 tw:w-[22rem] tw:max-w-[90vw] tw:p-1.5 tw:text-left";
const LIST = "tw:m-0 tw:p-0 tw:list-none tw:max-h-[46vh] tw:overflow-y-auto";
const LINE = [
  "aa-set tw:flex tw:items-center tw:gap-1 tw:rounded-lg tw:hover:bg-accent-soft tw:focus-within:bg-accent-soft",
].join(" ");
const OPEN = [
  "aa-set-open tw:flex-1 tw:min-w-0 tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:items-center tw:gap-2 tw:py-1.5",
  "tw:px-2.5 tw:border-0 tw:rounded-lg tw:bg-transparent tw:text-ink tw:text-left tw:cursor-pointer",
  "tw:[&]:[font:400_.86rem_var(--sans)] tw:[&_strong]:block tw:[&_strong]:font-semibold tw:[&_strong]:truncate",
  "tw:[&_small]:block tw:[&_small]:truncate tw:[&_small]:text-muted tw:[&_small]:text-[.78rem] tw:[&_svg]:text-ok",
].join(" ");
const DROP = [
  "aa-set-drop tw:flex-none tw:inline-flex tw:items-center tw:gap-1 tw:py-1 tw:px-2 tw:border-0 tw:rounded-md",
  "tw:bg-transparent tw:text-muted tw:cursor-pointer tw:hover:text-bad tw:[&]:[font:400_.78rem_var(--sans)]",
  "tw:[&.aa-on]:text-bad",
].join(" ");
const ASK = [
  "aa-set-ask tw:mx-1 tw:mb-1.5 tw:mt-1 tw:py-2 tw:px-2.5 tw:rounded-lg tw:bg-paper-2 tw:text-[.8rem] tw:text-ink",
  "tw:[&_p]:m-0 tw:[&_p]:mb-2",
].join(" ");
const FORM = [
  "aa-set-save tw:flex tw:gap-1.5 tw:m-0 tw:pt-2 tw:px-1 tw:pb-1 tw:[ul_+_&]:mt-1.5 tw:[ul_+_&]:border-t",
  "tw:[ul_+_&]:border-t-line tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:py-1 tw:[&_input]:px-2.5",
  "tw:[&_input]:border tw:[&_input]:border-line-2 tw:[&_input]:rounded-md tw:[&_input]:bg-surface",
  "tw:[&_input]:text-ink tw:[&_input]:[font:400_.86rem_var(--sans)]",
].join(" ");
const NOTE = "tw:m-0 tw:px-2.5 tw:pt-1.5 tw:pb-1 tw:text-muted tw:text-[.8rem]";
const SMALL = 14;

function thingsInWords(set: WatchSet): string {
  return `${set.things.length === 1 ? "1 thing" : `${set.things.length} things`}: ${set.things.join(", ")}`;
}

interface LineProps {
  set: WatchSet;
  /** Whether it's asking before it drops what's in no set. */
  isAsking: boolean;
  onAsk: () => void;
  onOpened: () => void;
}

function SetLine({ set, isAsking, onAsk, onOpened }: LineProps) {
  const [isSure, setSure] = useState(false);
  const loss = lossWords(wall.value?.unsaved ?? []);
  const isAsIs = set.is_open && !set.is_changed;
  const open = () => {
    onOpened();
    void openSet(set.name);
  };
  const pick = () => {
    if (isAsIs) onOpened();
    else if (loss) onAsk();
    else open();
  };
  return (
    <li>
      <div class={LINE}>
        <button type="button" class={OPEN} aria-current={set.is_open} title={set.things.join(", ")} onClick={pick}>
          <span class="tw:min-w-0">
            <strong>{set.name}</strong>
            <small>{thingsInWords(set)}</small>
          </span>
          {isAsIs ? <Icon of={Check} size={SMALL} /> : null}
        </button>
        <button
          type="button"
          class={`${DROP}${isSure ? " aa-on" : ""}`}
          aria-label={isSure ? `Yes, delete the set ${set.name}` : `Delete the set ${set.name}`}
          title="Deletes the set. What's on the wall stays"
          onBlur={() => setSure(false)}
          onClick={() => (isSure ? void forgetSet(set.name) : setSure(true))}
        >
          <Icon of={Trash2} size={SMALL} />
          {isSure ? "Delete?" : null}
        </button>
      </div>
      {isAsking && loss ? (
        <div class={ASK} role="alert">
          <p>{`${loss} Save the wall below to keep it.`}</p>
          <button type="button" class={GHOST} onClick={open}>
            {`Open ${set.name} anyway`}
          </button>
        </div>
      ) : null}
    </li>
  );
}

function SaveForm({ sets, onSaved }: { sets: WatchSet[]; onSaved: () => void }) {
  const [name, setName] = useState("");
  const replaced = setNamed(sets, name);
  const save = async (event: Event) => {
    event.preventDefault();
    if (name.trim() && (await saveSet(name))) onSaved();
  };
  return (
    <form class={FORM} onSubmit={save}>
      <input
        type="text"
        aria-label="Name for this wall"
        placeholder="Save this wall as…"
        autocomplete="off"
        maxLength={LONGEST_NAME}
        value={name}
        onInput={(event) => setName(event.currentTarget.value)}
      />
      <button type="submit" class={GHOST} disabled={!name.trim()}>
        {replaced ? "Replace" : "Save"}
      </button>
    </form>
  );
}

function SetsBox({ close }: { close: () => void }) {
  const [asking, setAsking] = useState("");
  const sets = wall.value?.sets ?? [];
  const isEmpty = !wall.value?.tiles.length;
  return (
    <>
      {sets.length ? (
        <ul class={LIST} aria-label="Saved sets">
          {sets.map((set) => (
            <SetLine
              key={set.name}
              set={set}
              isAsking={asking === set.name}
              onAsk={() => setAsking(set.name)}
              onOpened={close}
            />
          ))}
        </ul>
      ) : (
        <p class={NOTE}>Give this wall a name, like Checkout or Nightly ETL, and open it again with a click.</p>
      )}
      {isEmpty ? null : <SaveForm sets={sets} onSaved={close} />}
    </>
  );
}

/** The button beside "Watch something": the open set's name, and once the wall differs from it, saving that. */
export function SetsMenu() {
  const opened = openSetOf(wall.value);
  return (
    <div class="tw:flex tw:items-center tw:gap-2">
      {opened?.is_changed ? (
        <button
          type="button"
          class={`${GHOST} aa-set-keep`}
          title={`${opened.name} holds something else than the wall does now`}
          onClick={() => void saveSet(opened.name)}
        >
          <Icon of={Save} size={SMALL} />
          {`Save changes to ${opened.name}`}
        </button>
      ) : null}
      <Popup
        hint="Keep this wall under a name, or open one you kept"
        buttonClass={`${GHOST} aa-sets`}
        boxClass={BOX}
        title="Saved sets"
        face={
          <>
            <Icon of={Layers} size={SMALL} />
            {opened?.name ?? "Sets"}
          </>
        }
      >
        {(close) => <SetsBox close={close} />}
      </Popup>
    </div>
  );
}

/** On the empty wall: the saved sets, a button each. */
export function SetsToOpen() {
  const sets = wall.value?.sets ?? [];
  if (!sets.length) return null;
  return (
    <div class="aa-sets-first tw:flex tw:flex-wrap tw:items-center tw:justify-center tw:gap-2 tw:mb-3">
      {sets.map((set) => (
        <button
          key={set.name}
          type="button"
          class={RUN}
          title={set.things.join(", ")}
          onClick={() => openSet(set.name)}
        >
          <Icon of={Layers} />
          {`Open ${set.name}`}
        </button>
      ))}
    </div>
  );
}
