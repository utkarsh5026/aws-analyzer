/**
 * The model the agent answers with: a pill saying which and where what it sends goes (Amazon Bedrock stays in AWS),
 * and a panel to switch to another: a provider, a model, and what that provider needs (an endpoint, a key, Azure's
 * deployment and API version). The model is made at once on the server, so a missing key or package is said here,
 * and the agent keeps the one it had. With no model set up, the panel shows open, with the hint that says how.
 */

import { Cpu, Settings2, X } from "lucide-preact";
import { useState } from "preact/hooks";
import { type AgentModel, type AgentSetup, useModel } from "../../api/agent";
import { GHOST, RUN } from "../look";

const PILL = [
  "aa-ag-model tw:inline-flex tw:items-center tw:gap-2 tw:h-8 tw:pl-3 tw:pr-1 tw:border tw:border-line-2",
  "tw:rounded-full tw:bg-surface tw:text-[.84rem] tw:text-muted",
].join(" ");
const DOT = "tw:w-2 tw:h-2 tw:rounded-full tw:[.aa-ready_&]:bg-ok tw:[.aa-unset_&]:bg-warn";
const SWITCH = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:h-6 tw:px-2.5 tw:rounded-full tw:border-0 tw:bg-paper-2",
  "tw:cursor-pointer tw:text-ink tw:text-[.78rem] tw:hover:bg-accent-soft tw:hover:text-accent",
].join(" ");
const PANEL = [
  "aa-ag-model-panel tw:w-full tw:max-w-[760px] tw:flex tw:flex-col tw:gap-3.5 tw:p-5 tw:border tw:border-line",
  "tw:rounded-2xl tw:bg-surface tw:[box-shadow:0_18px_40px_-28px_rgba(43,38,34,.35)]",
  "tw:[animation:aa-rise_.3s_ease_both] tw:motion-reduce:[animation:none]",
  "tw:[&_label]:flex tw:[&_label]:flex-col tw:[&_label]:gap-1 tw:[&_label]:text-[.8rem] tw:[&_label]:text-muted",
  "tw:[&_:is(input,select)]:h-9 tw:[&_:is(input,select)]:px-2.5 tw:[&_:is(input,select)]:border",
  "tw:[&_:is(input,select)]:border-line-2 tw:[&_:is(input,select)]:rounded-lg tw:[&_:is(input,select)]:bg-page",
  "tw:[&:is(html_*)_:is(input,select)]:text-ink tw:[&:is(html_*)_:is(input,select)]:[font:inherit]",
].join(" ");

/** Which fields a provider needs besides its model. */
function needs(provider: string): { endpoint: boolean; key: boolean; azure: boolean } {
  const isAzure = provider === "azure";
  return { endpoint: provider !== "bedrock", key: provider !== "bedrock", azure: isAzure };
}

/** The pill naming the model, with Change. */
export function ModelPill({ model, onOpen }: { model: AgentModel; onOpen: () => void }) {
  return (
    <p class={`${PILL} ${model.ready ? "aa-ready" : "aa-unset"}`}>
      <span class={DOT} aria-hidden="true" />
      {model.ready ? (
        <span>
          Answering with <strong class="tw:text-ink tw:font-medium">{model.model}</strong>
          {model.title ? ` · ${model.title}` : ""}
        </span>
      ) : (
        <span>No model set up yet</span>
      )}
      <button type="button" class={SWITCH} onClick={onOpen}>
        <Settings2 size={13} aria-hidden="true" />
        {model.ready ? "Change" : "Set up"}
      </button>
    </p>
  );
}

/** The panel that switches the model. */
export function ModelPanel({
  model,
  onClose,
  onChanged,
}: {
  model: AgentModel;
  onClose: () => void;
  onChanged: (setup: AgentSetup) => void;
}) {
  const [provider, setProvider] = useState(model.provider || "bedrock");
  const [name, setName] = useState(model.provider === provider ? model.model : "");
  const [endpoint, setEndpoint] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [deployment, setDeployment] = useState("");
  const [apiVersion, setApiVersion] = useState("");
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState(false);
  const choice = model.providers.find((each) => each.name === provider);
  const fields = needs(provider);

  const use = async (event: Event) => {
    event.preventDefault();
    setWorking(true);
    setProblem("");
    try {
      const setup = await useModel({
        provider,
        model: name,
        endpoint,
        api_key: apiKey,
        deployment,
        api_version: apiVersion,
      });
      setApiKey("");
      onChanged(setup);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setWorking(false);
    }
  };

  return (
    <form class={PANEL} onSubmit={use}>
      <header class="tw:flex tw:items-center tw:gap-2.5">
        <Cpu size={17} class="tw:text-accent" aria-hidden="true" />
        <span class="tw:font-semibold">The model it answers with</span>
        {model.ready ? (
          <button type="button" class={`${GHOST} tw:ml-auto`} aria-label="Close" onClick={onClose}>
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      {model.hint ? <p class="tw:m-0 tw:text-[.88rem] tw:leading-[1.55] tw:text-ink">{model.hint}</p> : null}
      {model.ready && model.place ? (
        <p class="tw:m-0 tw:text-muted tw:text-[.84rem]">
          Now: what it sends goes to {model.place}. {model.price}
        </p>
      ) : null}
      <div class="tw:grid tw:gap-3 tw:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
        <label>
          Provider
          <select value={provider} onChange={(event) => setProvider(event.currentTarget.value)}>
            {model.providers.map((each) => (
              <option key={each.name} value={each.name}>
                {each.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Model
          <input
            value={name}
            placeholder={choice?.default || choice?.example || "the model's ID"}
            onInput={(event) => setName(event.currentTarget.value)}
          />
        </label>
        {fields.azure ? (
          <>
            <label>
              Deployment
              <input value={deployment} onInput={(event) => setDeployment(event.currentTarget.value)} />
            </label>
            <label>
              API version
              <input
                value={apiVersion}
                placeholder="2024-10-21"
                onInput={(event) => setApiVersion(event.currentTarget.value)}
              />
            </label>
          </>
        ) : null}
        {fields.endpoint ? (
          <label>
            Endpoint (optional)
            <input
              value={endpoint}
              placeholder="https://…"
              onInput={(event) => setEndpoint(event.currentTarget.value)}
            />
          </label>
        ) : null}
        {fields.key ? (
          <label>
            API key {choice?.key_env ? `(else ${choice.key_env})` : "(optional)"}
            <input
              type="password"
              autocomplete="off"
              value={apiKey}
              onInput={(event) => setApiKey(event.currentTarget.value)}
            />
          </label>
        ) : null}
      </div>
      {provider === "bedrock" ? (
        <p class="tw:m-0 tw:text-muted tw:text-[.82rem]">
          Amazon Bedrock is called with this server's own AWS credentials, so what the agent sends stays in AWS. A short
          name like <code>sonnet</code> finds the region's model.
        </p>
      ) : null}
      {problem ? (
        <p class="tw:m-0 tw:py-2 tw:px-3 tw:border-l-3 tw:border-l-warn tw:bg-warn-soft tw:text-[.86rem]">{problem}</p>
      ) : null}
      <div class="tw:flex tw:items-center tw:gap-2.5">
        <button class={RUN} type="submit" disabled={working}>
          {working ? "Trying it…" : "Use this model"}
        </button>
        <span class="tw:text-muted tw:text-[.8rem]">It starts a new conversation.</span>
      </div>
    </form>
  );
}
