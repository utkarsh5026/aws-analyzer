/**
 * Which model the agent answers with, in the question box beside Send: a quiet button naming it, that opens a menu
 * over the page (ModelPicker.tsx, loaded with import() the first time it opens) where one click switches. The menu
 * takes the side of the box with more room, and Esc or a press outside closes it. A session keeps the model it started
 * with, so picking another in one asks first, then opens a new session. The server makes the model at once, so a missing key or package is said in
 * the menu and the agent keeps the one it had. With no model set up yet, the button says so and the menu starts open, saying why when
 * a model is named that no provider is known to serve.
 */

import { ChevronDown } from "lucide-preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type AgentModel, type AgentSetup, type ModelAsked, useModel } from "../../api/agent";
import { modelTitle } from "../../lib/modelPicker";
import { BOX_BUTTON, POP } from "../chat/Popup";
import { LOADING } from "../look";
import { useOutsidePress } from "../useOutsidePress";

const BUTTON = [
  `aa-ag-model ${BOX_BUTTON} tw:flex-none tw:self-end tw:max-w-[240px] tw:mb-0.5 tw:text-muted tw:hover:text-ink`,
  "tw:[&[aria-expanded=true]]:text-ink tw:[&.aa-unset]:bg-accent-soft tw:[&.aa-unset]:text-accent-deep",
  "tw:[&.aa-unset]:font-medium tw:[.aa-large_&]:mb-1",
].join(" ");
const CARET = [
  "tw:flex-none tw:[transition:transform_.12s] tw:motion-reduce:[transition:none]",
  "tw:[[aria-expanded=true]>&]:[transform:rotate(180deg)]",
].join(" ");
const MENU = `aa-mp-pop ${POP} tw:right-0 tw:w-[600px] tw:max-w-full tw:overflow-hidden`;
const UP = "tw:bottom-[calc(100%_+_8px)]";
const DOWN = "tw:top-[calc(100%_+_8px)]";
const TALLEST = 460;
const SHORTEST = 300;
const EDGE_ROOM = 20;
const ESCAPE = "Escape";

type PickerModule = typeof import("./ModelPicker");

interface Place {
  opensUp: boolean;
  tall: number;
}

/** What to switch to: what the server is asked, and what the page calls it meanwhile. */
export interface ModelChoice {
  asked: ModelAsked;
  name: string;
}

/** The side of the question box with more room for the menu, and how tall it can be there. */
function placeBeside(box: DOMRect): Place {
  const bar = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar")) || 0;
  const above = box.top - bar - EDGE_ROOM;
  const below = window.innerHeight - box.bottom - EDGE_ROOM;
  const opensUp = above > below;
  return { opensUp, tall: Math.max(SHORTEST, Math.min(TALLEST, opensUp ? above : below)) };
}

/** The menu's inside, loaded the first time it opens. */
function usePicker(isOpen: boolean): PickerModule["default"] | null {
  const [picker, setPicker] = useState<PickerModule["default"] | null>(null);
  useEffect(() => {
    if (!isOpen || picker) return;
    import("./ModelPicker").then((module) => setPicker(() => module.default));
  }, [isOpen, picker]);
  return picker;
}

export function ModelMenu({
  model,
  inSession,
  onChanged,
}: {
  model: AgentModel;
  /** Whether a session is open, which keeps `model`: another one answers in a new session. */
  inSession: boolean;
  onChanged: (setup: AgentSetup) => void;
}) {
  const [isOpen, setOpen] = useState(!model.ready);
  const [place, setPlace] = useState<Place>({ opensUp: false, tall: TALLEST });
  const [asking, setAsking] = useState<ModelChoice | null>(null);
  const [switching, setSwitching] = useState("");
  const [problem, setProblem] = useState(model.ready || !model.model ? "" : model.hint);
  const holder = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const Picker = usePicker(isOpen);

  const close = () => {
    setOpen(false);
    setAsking(null);
    setProblem("");
  };
  useOutsidePress(holder, isOpen, close);
  useLayoutEffect(() => {
    const box = holder.current?.parentElement;
    if (isOpen && box) setPlace(placeBeside(box.getBoundingClientRect()));
  }, [isOpen]);

  const change = async (choice: ModelChoice) => {
    setAsking(null);
    setProblem("");
    setSwitching(choice.name);
    try {
      const setup = await useModel(choice.asked);
      close();
      onChanged(setup);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setSwitching("");
    }
  };
  const pick = (choice: ModelChoice) => {
    setProblem("");
    if (inSession) setAsking(choice);
    else change(choice);
  };
  useLayoutEffect(() => {
    if (!isOpen) return;
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== ESCAPE) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      button.current?.focus();
    };
    document.addEventListener("keydown", pressed, true);
    return () => document.removeEventListener("keydown", pressed, true);
  }, [isOpen]);

  const name = model.ready ? modelTitle(model.provider, model.model) : "Pick a model";
  const about = model.ready ? `What it sends goes to ${model.place}. ${model.price}` : "The agent needs a model first";
  return (
    <div ref={holder} class="tw:contents">
      <button
        ref={button}
        type="button"
        class={`${BUTTON}${model.ready ? "" : " aa-unset"}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={model.ready ? `Model: ${name}. Change it` : name}
        title={about}
        onClick={() => (isOpen ? close() : setOpen(true))}
      >
        <span class="tw:truncate">{name}</span>
        <ChevronDown size={14} class={CARET} aria-hidden="true" />
      </button>
      {isOpen ? (
        <div
          class={`${MENU} ${place.opensUp ? UP : DOWN}`}
          style={{ height: `${place.tall}px` }}
          role="dialog"
          aria-label="The model it answers with"
        >
          {Picker ? (
            <Picker
              model={model}
              inSession={inSession}
              switching={switching}
              problem={problem}
              asking={asking}
              onPick={pick}
              onAnswer={(isYes) => (isYes && asking ? change(asking) : setAsking(null))}
            />
          ) : (
            <p class={`${LOADING} tw:p-4`}>Opening the models…</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
