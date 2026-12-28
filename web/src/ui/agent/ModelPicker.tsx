/**
 * The inside of the agent's model menu: the providers down the left, and beside them what the one picked offers. For
 * Amazon Bedrock that's one list (BedrockModels.tsx) where a click switches; for any other, its model names and the key
 * it needs (OtherProvider.tsx). Along the bottom, what's going on: the model being switched to, what went wrong, or,
 * in a session, whether to start a new one with it. Loaded with import() by ModelMenu, so react-icons isn't in the
 * first load.
 */

import { useState } from "preact/hooks";
import type { AgentModel } from "../../api/agent";
import { ProviderLogo } from "../chat/ProviderLogo";
import { GHOST, RUN } from "../look";
import { BedrockModels } from "./BedrockModels";
import type { ModelChoice } from "./ModelMenu";
import { OtherProvider } from "./OtherProvider";

const BEDROCK = "bedrock";
const FRAME = "aa-mp tw:grid tw:grid-cols-[176px_minmax(0,1fr)] tw:grid-rows-[minmax(0,1fr)_auto] tw:h-full";
const RAIL = [
  "aa-mp-rail tw:flex tw:flex-col tw:gap-0.5 tw:p-2 tw:bg-paper tw:border-r tw:border-r-line tw:overflow-y-auto",
].join(" ");
const PROVIDER = [
  "aa-mp-provider tw:flex tw:items-center tw:gap-2 tw:w-full tw:py-2 tw:px-2 tw:border-0 tw:rounded-lg",
  "tw:[background:none] tw:font-sans tw:text-[.85rem] tw:text-left tw:text-muted tw:whitespace-nowrap tw:cursor-pointer",
  "tw:hover:text-ink tw:hover:bg-paper-2 tw:[&.aa-on]:bg-surface tw:[&.aa-on]:text-ink tw:[&.aa-on]:font-medium",
  "tw:[&.aa-on]:[box-shadow:0_1px_2px_rgba(20,32,28,.12)]",
].join(" ");
const STRIP = [
  "aa-mp-strip tw:[grid-column:1/-1] tw:flex tw:items-center tw:gap-2.5 tw:m-0 tw:py-2.5 tw:px-3.5 tw:border-t",
  "tw:border-t-line tw:text-[.84rem] tw:leading-[1.45] tw:[&.aa-bad]:bg-warn-soft tw:max-h-[130px] tw:overflow-y-auto",
].join(" ");

interface PickerProps {
  model: AgentModel;
  /** Whether `model` is an open session's, not the one new sessions answer with. */
  inSession: boolean;
  /** The model being switched to; '' for none. */
  switching: string;
  problem: string;
  /** The model picked in a session, waiting for a yes. */
  asking: ModelChoice | null;
  onPick: (choice: ModelChoice) => void;
  onAnswer: (isYes: boolean) => void;
}

function Strip({ switching, problem, asking, onAnswer }: Omit<PickerProps, "model" | "inSession" | "onPick">) {
  if (switching) {
    return (
      <p class={STRIP} role="status">
        Switching to {switching}…
      </p>
    );
  }
  if (problem) {
    return (
      <p class={`${STRIP} aa-bad`} role="alert">
        {problem}
      </p>
    );
  }
  if (!asking) return null;
  return (
    <div class={STRIP} role="alertdialog" aria-label={`Switch to ${asking.name}?`}>
      <span class="tw:flex-1 tw:min-w-0">
        <strong class="tw:font-semibold">Switch to {asking.name}?</strong> It answers in a new session; this one keeps
        its model.
      </span>
      <button type="button" class={GHOST} onClick={() => onAnswer(false)}>
        Keep this one
      </button>
      <button type="button" class={`${RUN} tw:[&]:py-[5px] tw:[&]:px-3.5 tw:font-sans`} onClick={() => onAnswer(true)}>
        Switch
      </button>
    </div>
  );
}

export default function ModelPicker(props: PickerProps) {
  const { model, inSession, switching, problem, asking, onPick, onAnswer } = props;
  const [provider, setProvider] = useState(model.provider || BEDROCK);
  const choice = model.providers.find((each) => each.name === provider);
  const isBusy = Boolean(switching);
  return (
    <div class={FRAME}>
      <div class={RAIL} role="tablist" aria-label="Provider" aria-orientation="vertical">
        {model.providers.map((each) => (
          <button
            key={each.name}
            type="button"
            role="tab"
            aria-selected={each.name === provider}
            class={`${PROVIDER}${each.name === provider ? " aa-on" : ""}`}
            onClick={() => setProvider(each.name)}
          >
            <ProviderLogo provider={each.title} bare />
            {each.title}
          </button>
        ))}
      </div>
      {choice && provider !== BEDROCK ? (
        <OtherProvider
          key={provider}
          choice={choice}
          inUse={provider === model.provider ? model.model : ""}
          busy={isBusy}
          onPick={onPick}
        />
      ) : (
        <BedrockModels
          busy={isBusy}
          picked={asking?.asked.model ?? ""}
          sessionModel={inSession ? model.model : ""}
          onPick={onPick}
        />
      )}
      <Strip switching={switching} problem={problem} asking={asking} onAnswer={onAnswer} />
    </div>
  );
}
