import { Check, ChevronRight, CircleHelp, Minus, X } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Answer, Mark, Point, PointVerdict } from "../api";
import { paintQuotes, plainQuote } from "../quote";
import {
  factsBehind,
  formatCost,
  formatSeconds,
  type Item,
  kindLabel,
  type Step,
  stageOf,
  type Test,
  type Tone,
  VERDICTS,
} from "../test";
import { Markdown } from "./Markdown";
import { Trace } from "./Trace";
import { Stamp } from "./Verdict";

const POINTS: Record<PointVerdict, { icon: typeof Check; tone: Tone; label: string }> = {
  stated: { icon: Check, tone: "right", label: "It said so" },
  missing: { icon: Minus, tone: "part", label: "It didn't say this" },
  wrong: { icon: X, tone: "wrong", label: "It said otherwise" },
  unsure: { icon: CircleHelp, tone: "part", label: "The marker couldn't settle this" },
};

/** The call a trace asked to see, and how many times one was asked for. */
interface Asked {
  key: string;
  times: number;
}

interface PointProps {
  point: Point;
  marked: { verdict: PointVerdict; quote: string } | undefined;
  test: Test;
  onQuote: (quote: string) => void;
}

function KeyPoint({ point, marked, test, onQuote }: PointProps) {
  const how = marked && POINTS[marked.verdict];
  const Icon = how?.icon;
  const quote = marked?.quote ?? "";
  return (
    <li class={how ? `tone-${how.tone}` : ""} onPointerEnter={() => onQuote(quote)} onPointerLeave={() => onQuote("")}>
      <span class="point-icon">{Icon && <Icon size={16} strokeWidth={2.75} aria-hidden="true" />}</span>
      <div>
        <p class="point-says">{point.says}</p>
        {how && (
          <p class="point-how">
            {how.label}
            {quote && <q>{plainQuote(quote)}</q>}
          </p>
        )}
        <details>
          <summary>The fact it rests on</summary>
          {factsBehind(point, test).map(({ fact, now }) => (
            <p key={fact.key}>
              {fact.says}
              {now && now !== fact.says && <em> Read again after the answer: {now}</em>}
            </p>
          ))}
        </details>
      </div>
    </li>
  );
}

function WrongClaims({ mark, test }: { mark: Mark; test: Test }) {
  if (!mark.wrong_claims.length) return null;
  return (
    <div class="claims">
      <h3>It also says something untrue</h3>
      {mark.wrong_claims.map((claim) => (
        <p key={claim.quote}>
          <q>{plainQuote(claim.quote)}</q> {claim.why} {test.sheet?.facts.find((fact) => fact.key === claim.fact)?.says}
        </p>
      ))}
    </div>
  );
}

/** What a right answer says, each point ticked or crossed once the answer is marked. */
function AnswerKey({ item, test, onQuote }: { item: Item; test: Test; onQuote: (quote: string) => void }) {
  return (
    <section class="key">
      <h3>A right answer says</h3>
      <ul>
        {item.question.points.map((point, place) => (
          <KeyPoint key={point.says} point={point} marked={item.mark?.points[place]} test={test} onQuote={onQuote} />
        ))}
      </ul>
      {item.mark && <WrongClaims mark={item.mark} test={test} />}
    </section>
  );
}

/** What's shown of a call: `wanted` is how many times a trace asked for it, 0 for never. */
function StepLine({ step, startedAt, wanted }: { step: Step; startedAt: number; wanted: number }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!wanted || !box.current) return;
    box.current.open = true;
    box.current.scrollIntoView({ block: "center" });
  }, [wanted]);
  const at = <time>{formatSeconds(Math.max(0, step.from - startedAt))}</time>;
  const { call } = step;
  if (!call) {
    return (
      <li>
        {at}
        <p class="step-said">{step.text}</p>
      </li>
    );
  }
  return (
    <li class={`is-${call.state}`}>
      {at}
      <details ref={box}>
        <summary>
          <ChevronRight size={14} aria-hidden="true" />
          <span class="step-words">{call.words}</span>
          <code>{call.code}</code>
          <span class="step-found">{call.error || call.summary}</span>
        </summary>
        {call.covered && <p class="small">Covered {call.covered}</p>}
        <pre>{call.result || "Nothing came back yet."}</pre>
        {call.is_cut && <p class="small">The rest is cut here; the agent read all of it.</p>}
      </details>
    </li>
  );
}

function Steps({ item, asked }: { item: Item; asked: Asked }) {
  if (!item.steps.length) return null;
  return (
    <section class="steps">
      <h3>What it did</h3>
      <ol>
        {item.steps.map((step) => (
          <StepLine
            key={step.key}
            step={step}
            startedAt={item.askedAt ?? 0}
            wanted={asked.key === step.key ? asked.times : 0}
          />
        ))}
      </ol>
    </section>
  );
}

function answerNumbers(answer: Answer): string {
  const parts = [
    formatSeconds(answer.seconds),
    `${answer.calls.length} tool ${answer.calls.length === 1 ? "call" : "calls"}`,
    `${answer.aws_reads} AWS reads`,
    `${answer.tokens.toLocaleString()} tokens`,
  ];
  if (answer.cost !== null) parts.push(formatCost(answer.cost));
  if (answer.was_rechecked) parts.push("checked itself once more");
  return parts.join(" · ");
}

/** The answer, with the words the marks rest on highlighted: green where right, red where not. */
function AnswerText({ answer, mark, pointedAt }: { answer: Answer; mark: Mark | null; pointedAt: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const quotes = (verdict: PointVerdict) =>
      (mark?.points ?? []).flatMap((point) => (point.verdict === verdict && point.quote ? [point.quote] : []));
    paintQuotes(box.current, "said-right", quotes("stated"));
    paintQuotes(box.current, "said-wrong", [
      ...quotes("wrong"),
      ...(mark?.wrong_claims ?? []).map((claim) => claim.quote),
    ]);
  }, [mark]);
  useEffect(() => {
    if (box.current) paintQuotes(box.current, "pointed-at", pointedAt ? [pointedAt] : []);
  }, [pointedAt]);
  return (
    <section class="answer">
      <h3>What the agent answered</h3>
      <div class="answer-text" ref={box}>
        {answer.error && <p class="trouble">{answer.error}</p>}
        <Markdown nodes={answer.nodes} />
        {answer.findings.length > 0 && (
          <ul class="findings">
            {answer.findings.map((finding) => (
              <li key={finding.says}>{finding.says}</li>
            ))}
          </ul>
        )}
      </div>
      {answer.unbacked.length > 0 && (
        <p class="unbacked">No tool returned {answer.unbacked.join(", ")}, though the answer says it.</p>
      )}
      <p class="small">{answerNumbers(answer)}</p>
    </section>
  );
}

const PENDING = {
  waiting: "Waiting for an agent to be free.",
  answering: "The agent is working on it. It hasn't seen the points on the left.",
  marking: "",
  marked: "",
};

/** One question in full: what a right answer says beside what the agent did and answered. */
export function Inspector({ item, test }: { item: Item; test: Test }) {
  const [pointedAt, setPointedAt] = useState("");
  const [asked, setAsked] = useState<Asked>({ key: "", times: 0 });
  const showCall = (key: string) => setAsked(({ times }) => ({ key, times: times + 1 }));
  const { question, mark, answer, slips } = item;
  const pending = PENDING[stageOf(item)];
  return (
    <article class="inspector">
      <header>
        <div>
          <p class="small">
            Question {question.number} · {kindLabel(question.kind)}
          </p>
          <h2>{question.text}</h2>
          {mark && <p>{mark.why || VERDICTS[mark.verdict].means}</p>}
        </div>
        {mark && <Stamp key={question.number} verdict={mark.verdict} isLarge />}
      </header>
      {slips.length > 0 && (
        <section class="traces" aria-label="Where it went wrong">
          {slips.map((slip, place) => (
            <Trace
              key={`${slip.point}-${slip.claim}`}
              slip={slip}
              item={item}
              test={test}
              isOpen={!place}
              onCall={showCall}
            />
          ))}
        </section>
      )}
      <div class="inspector-body">
        <AnswerKey item={item} test={test} onQuote={setPointedAt} />
        <div class="work">
          {pending && <p class="pending">{pending}</p>}
          {answer && <AnswerText answer={answer} mark={mark} pointedAt={pointedAt} />}
          <Steps item={item} asked={asked} />
        </div>
      </div>
    </article>
  );
}
