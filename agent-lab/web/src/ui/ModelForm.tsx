import { useState } from "preact/hooks";
import { type LabOptions, useModel } from "../api";

interface Props {
  lab: LabOptions;
  onDone: (lab: LabOptions) => void;
  onCancel: (() => void) | null;
}

/** Gives the agent a model: a provider, a model name, and what that provider needs. */
export function ModelForm({ lab, onDone, onCancel }: Props) {
  const [provider, setProvider] = useState(lab.providers[0]?.name ?? "");
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const picked = lab.providers.find((each) => each.name === provider);

  const save = async (event: Event) => {
    event.preventDefault();
    const boxes = new FormData(event.currentTarget as HTMLFormElement);
    const box = (name: string) => String(boxes.get(name) ?? "").trim();
    setSaving(true);
    setProblem("");
    try {
      const settings = { endpoint: box("endpoint"), api_key: box("api_key"), api_version: box("api_version") };
      onDone(await useModel({ provider, model: box("model"), ...settings }));
    } catch (error) {
      setProblem((error as Error).message);
      setSaving(false);
    }
  };

  return (
    <form class="model-form" onSubmit={save}>
      <h2>Which model should the agent answer with?</h2>
      <label>
        <span>Provider</span>
        <select value={provider} onChange={(event) => setProvider(event.currentTarget.value)}>
          {lab.providers.map((each) => (
            <option key={each.name} value={each.name}>
              {each.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{provider === "azure" ? "Deployment" : "Model"}</span>
        <input name="model" list="models" autocomplete="off" placeholder={picked?.suggestions[0] ?? ""} />
        <datalist id="models">
          {picked?.suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </label>
      {picked?.asks_endpoint && (
        <label>
          <span>Address</span>
          <input
            name="endpoint"
            placeholder={provider === "azure" ? "https://<resource>.openai.azure.com" : "Optional"}
          />
        </label>
      )}
      {picked?.asks_key && (
        <label>
          <span>API key</span>
          <input
            name="api_key"
            type="password"
            autocomplete="off"
            placeholder={picked.key_env ? `Leave empty to use ${picked.key_env}` : ""}
          />
        </label>
      )}
      {picked?.asks_version && (
        <label>
          <span>API version</span>
          <input name="api_version" placeholder="Optional" />
        </label>
      )}
      <div class="order-end">
        <button type="submit" class="go" disabled={isSaving}>
          {isSaving ? "Checking" : "Use this model"}
        </button>
        {onCancel && (
          <button type="button" class="quiet" onClick={onCancel}>
            Keep {lab.model.name}
          </button>
        )}
      </div>
      {problem && (
        <p class="trouble" role="alert">
          {problem}
        </p>
      )}
      <p class="small">It's kept on this computer, in the file where aws-analyzer keeps its models.</p>
    </form>
  );
}
