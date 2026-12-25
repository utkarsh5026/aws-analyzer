import { ArrowRight } from "lucide-preact";
import { useState } from "preact/hooks";
import { type LabOptions, type Service, startTest, type TestSummary } from "../api";
import { countsLine, formatSeconds, markedIn } from "../test";
import { ModelForm } from "./ModelForm";
import { VerdictCells } from "./Verdict";

const FEWEST_TO_TRUST = 20;

function NumberBox(props: { label: string; value: number; most: number; onValue: (value: number) => void }) {
  const { label, value, most, onValue } = props;
  return (
    <input
      type="number"
      class="blank"
      aria-label={label}
      min={1}
      max={most}
      value={value}
      onInput={(event) => onValue(event.currentTarget.valueAsNumber)}
    />
  );
}

function ModelPick(props: {
  label: string;
  first: string;
  saved: string[];
  value: string;
  onPick: (v: string) => void;
}) {
  const { label, first, saved, value, onPick } = props;
  if (!saved.length) return <b>{first}</b>;
  return (
    <select class="blank" aria-label={label} value={value} onChange={(event) => onPick(event.currentTarget.value)}>
      <option value="">{first}</option>
      {saved.map((name) => (
        <option key={name}>{name}</option>
      ))}
    </select>
  );
}

function ServicePick(props: { services: Service[]; value: Service; onPick: (key: string) => void }) {
  const { services, value, onPick } = props;
  return (
    <select
      class="blank"
      aria-label="Service"
      value={value.key}
      onChange={(event) => onPick(event.currentTarget.value)}
    >
      {services.map(({ key, things }) => (
        <option key={key} value={key}>
          {things}
        </option>
      ))}
    </select>
  );
}

/** What to test, as a sentence with blanks to fill in. */
function Order({ lab, onChangeModel }: { lab: LabOptions; onChangeModel: () => void }) {
  const [questions, setQuestions] = useState(8);
  const [atOnce, setAtOnce] = useState(3);
  const [usd, setUsd] = useState("");
  const [model, setModel] = useState("");
  const [marker, setMarker] = useState("");
  const [isStarting, setStarting] = useState(false);
  const [problem, setProblem] = useState("");
  const lastTested = lab.services.find(({ title }) => title === lab.tests[0]?.service);
  const [serviceKey, setServiceKey] = useState(lastTested?.key ?? "");
  const service = lab.services.find(({ key }) => key === serviceKey) ?? lab.services[0];
  if (!service) return null;

  const start = async (event: Event) => {
    event.preventDefault();
    setStarting(true);
    setProblem("");
    const most = usd.trim() ? Number(usd.replace("$", "")) : null;
    const asked = { service: service.key, questions, side_by_side: atOnce, usd: most, model, marker };
    try {
      const test = await startTest(asked);
      location.hash = `#/test/${test.id}`;
    } catch (error) {
      setProblem((error as Error).message);
      setStarting(false);
    }
  };

  return (
    <form class="order" onSubmit={start}>
      <p>
        Write <NumberBox label="Questions" value={questions} most={lab.most_questions} onValue={setQuestions} />{" "}
        questions about the <ServicePick services={lab.services} value={service} onPick={setServiceKey} /> in{" "}
        <b>{service.place}</b>, and have{" "}
        <NumberBox label="Answered at once" value={atOnce} most={lab.most_side_by_side} onValue={setAtOnce} /> agents
        answer them side by side.
      </p>
      <p>
        <ModelPick
          label="The agent's model"
          first={lab.model.name}
          saved={lab.saved_models}
          value={model}
          onPick={setModel}
        />{" "}
        answers.{" "}
        <ModelPick
          label="The model that marks"
          first="The same model"
          saved={lab.saved_models}
          value={marker}
          onPick={setMarker}
        />{" "}
        writes the questions and marks the answers. Stop at{" "}
        <input
          class="blank blank-usd"
          inputMode="decimal"
          aria-label="Most the models may cost, in dollars"
          placeholder="any cost"
          value={usd}
          onInput={(event) => setUsd(event.currentTarget.value)}
        />
        .
      </p>
      <div class="order-end">
        <button type="submit" class="go" disabled={isStarting}>
          {isStarting ? "Starting" : "Run the test"} <ArrowRight size={18} aria-hidden="true" />
        </button>
        {!lab.is_demo && (
          <button type="button" class="quiet" onClick={onChangeModel}>
            Use another model
          </button>
        )}
      </div>
      {problem && (
        <p class="trouble" role="alert">
          {problem}
        </p>
      )}
      <p class="small">
        {lab.is_demo
          ? "This account is made up and the model is a script with a few planned mistakes, so it shows how a test looks, not how good a real model is."
          : `AWS is only read. ${service.sends} go to ${lab.model.place}, to write the questions and mark the answers.`}
        {!lab.is_demo && lab.model.price && ` ${lab.model.price}`}
        {questions < FEWEST_TO_TRUST &&
          ` Ask ${FEWEST_TO_TRUST} or more to compare two models: with fewer, one lucky answer changes the score.`}
      </p>
    </form>
  );
}

function when(startedAt: string): string {
  return new Date(startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function Earlier({ tests }: { tests: TestSummary[] }) {
  if (!tests.length) return null;
  return (
    <section class="earlier">
      <h2>Tests since the lab started</h2>
      <ul>
        {tests.map((test) => (
          <li key={test.id}>
            <a href={`#/test/${test.id}`}>
              <span class="earlier-score">
                {markedIn(test.verdicts) ? `${test.verdicts.right ?? 0} of ${markedIn(test.verdicts)}` : "None marked"}
              </span>
              <VerdictCells counts={test.verdicts} all={test.questions} />
              <span>{test.state === "running" ? "Running now" : countsLine(test.verdicts)}</span>
              <span class="earlier-about">
                {test.service}, {test.model}, {formatSeconds(test.seconds)}, at {when(test.started_at)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Start({ lab, onLab }: { lab: LabOptions; onLab: (lab: LabOptions) => void }) {
  const [isPickingModel, setPickingModel] = useState(false);
  const needsModel = !lab.model.is_ready;
  return (
    <div class="start">
      <h1>Is the agent right about your account?</h1>
      <p class="lede">
        The lab reads what's true in AWS now, has a model turn it into questions, and marks the agent's answers against
        it. You watch each one happen.
      </p>
      {needsModel || isPickingModel ? (
        <ModelForm
          lab={lab}
          onDone={(changed) => {
            onLab(changed);
            setPickingModel(false);
          }}
          onCancel={needsModel ? null : () => setPickingModel(false)}
        />
      ) : (
        <Order lab={lab} onChangeModel={() => setPickingModel(true)} />
      )}
      <Earlier tests={lab.tests} />
    </div>
  );
}
