/**
 * A provider other than Amazon Bedrock in the agent's model menu: its model names to pick or type, the key it needs
 * (or the variable the server reads it from when the box is empty), Azure's endpoint and deployment, and where what the
 * agent reads would go. A different server address, which few need, is folded away.
 */

import { useState } from "preact/hooks";
import type { ProviderChoice } from "../../api/agent";
import { RUN } from "../look";
import type { ModelChoice } from "./ModelMenu";

const PANE = [
  "aa-mp-other tw:flex tw:flex-col tw:gap-4 tw:min-w-0 tw:min-h-0 tw:p-4 tw:overflow-y-auto",
  "tw:[&_label]:flex tw:[&_label]:flex-col tw:[&_label]:gap-1.5 tw:[&_label]:text-[.82rem] tw:[&_label]:text-muted",
  "tw:[&_input]:h-9 tw:[&_input]:px-2.5 tw:[&_input]:border tw:[&_input]:border-line-2 tw:[&_input]:rounded-lg",
  "tw:[&_input]:bg-page tw:[&:is(html_*)_input]:[font:.9rem_var(--sans)] tw:[&:is(html_*)_input]:text-ink",
].join(" ");
const NAMES = "aa-mp-names tw:flex tw:flex-wrap tw:gap-1.5";
const NAME = [
  "tw:h-7 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-transparent tw:text-muted tw:font-sans",
  "tw:text-[.82rem] tw:cursor-pointer tw:hover:text-ink tw:hover:bg-paper-2 tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:border-transparent tw:[&.aa-on]:text-accent-deep tw:[&.aa-on]:font-medium",
].join(" ");
const FOLD = "tw:text-[.82rem] tw:text-muted tw:[&_summary]:cursor-pointer tw:[&_label]:mt-2";
const FOOT = "tw:flex tw:items-center tw:gap-3 tw:mt-auto";
const AZURE = "azure";
const OLLAMA = "ollama";
const OLLAMA_ADDRESS = "http://localhost:11434";

interface Field {
  label: string;
  value: string;
  onValue: (value: string) => void;
  placeholder?: string;
  isSecret?: boolean;
}

/** Where what the agent reads goes with this provider. */
function whereItGoes(choice: ProviderChoice): string {
  if (choice.name === OLLAMA) return "What the agent reads goes to your own server.";
  if (choice.name === AZURE) return "What the agent reads goes to your Azure deployment, outside AWS.";
  return `What the agent reads goes to ${choice.title}, outside AWS.`;
}

export function OtherProvider({
  choice,
  inUse,
  busy,
  onPick,
}: {
  choice: ProviderChoice;
  /** The provider's model the agent answers with now; '' for none. */
  inUse: string;
  busy: boolean;
  onPick: (choice: ModelChoice) => void;
}) {
  const isAzure = choice.name === AZURE;
  const isOllama = choice.name === OLLAMA;
  const [name, setName] = useState(inUse || (isAzure ? "" : (choice.suggestions[0] ?? "")));
  const [endpoint, setEndpoint] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiVersion, setApiVersion] = useState("");
  const wanted = name.trim();
  const canUse = !busy && (isAzure || Boolean(wanted));

  const use = () => {
    if (!canUse) return;
    onPick({
      asked: {
        provider: choice.name,
        model: isAzure ? "" : wanted,
        endpoint: endpoint.trim(),
        api_key: apiKey,
        deployment: isAzure ? wanted : "",
        api_version: apiVersion.trim(),
      },
      name: wanted || choice.title,
    });
  };
  const field = ({ label, value, onValue, placeholder = "", isSecret = false }: Field) => (
    <label>
      {label}
      <input
        type={(isSecret ? "password" : "text") as "text"}
        autocomplete="off"
        spellcheck={false}
        value={value}
        placeholder={placeholder}
        onInput={(event) => onValue(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          use();
        }}
      />
    </label>
  );

  return (
    <div class={PANE}>
      {isAzure ? (
        <>
          {field({
            label: "Endpoint",
            value: endpoint,
            onValue: setEndpoint,
            placeholder: "Uses AZURE_OPENAI_ENDPOINT if empty",
          })}
          {field({
            label: "Deployment",
            value: name,
            onValue: setName,
            placeholder: "Uses AZURE_OPENAI_DEPLOYMENT if empty",
          })}
        </>
      ) : (
        <div class="tw:flex tw:flex-col tw:gap-2">
          {field({ label: "Model", value: name, onValue: setName, placeholder: choice.example })}
          <div class={NAMES}>
            {choice.suggestions.map((each) => (
              <button
                key={each}
                type="button"
                class={`${NAME}${each === wanted ? " aa-on" : ""}`}
                aria-pressed={each === wanted}
                onClick={() => setName(each)}
              >
                {each}
              </button>
            ))}
          </div>
        </div>
      )}
      {isOllama
        ? field({ label: "Server address", value: endpoint, onValue: setEndpoint, placeholder: OLLAMA_ADDRESS })
        : field({
            label: "API key",
            value: apiKey,
            onValue: setApiKey,
            placeholder: choice.key_env ? `Uses ${choice.key_env} if empty` : "",
            isSecret: true,
          })}
      {isOllama ? null : (
        <details class={FOLD}>
          <summary>{isAzure ? "Use another API version" : "Use another server address"}</summary>
          {isAzure
            ? field({ label: "API version", value: apiVersion, onValue: setApiVersion, placeholder: "2024-10-21" })
            : field({ label: "Endpoint", value: endpoint, onValue: setEndpoint, placeholder: "https://…" })}
        </details>
      )}
      <div class={FOOT}>
        <span class="tw:flex-1 tw:text-[.8rem] tw:leading-[1.45] tw:text-muted">{whereItGoes(choice)}</span>
        <button
          type="button"
          class={`${RUN} tw:flex-none tw:max-w-[60%] tw:font-sans`}
          disabled={!canUse}
          onClick={use}
        >
          <span class="tw:truncate">Use {wanted || "it"}</span>
        </button>
      </div>
    </div>
  );
}
