import { useState } from "preact/hooks";
import { type FactLine, factGroups } from "../causes";
import type { Test } from "../test";
import { QuestionChip } from "./Causes";

function Line({ line, onOpen }: { line: FactLine; onOpen: (number: number) => void }) {
  const { fact, now, uses } = line;
  return (
    <li>
      <p>
        {fact.says}
        {now && <span class="fact-now">Read again after the answers: {now}</span>}
      </p>
      <span class="chips">
        {uses.map(({ number, tone, label }) => (
          <QuestionChip key={number} number={number} tone={tone ? `tone-${tone}` : ""} label={label} onOpen={onOpen} />
        ))}
      </span>
    </li>
  );
}

/** What's true in the account, by what it's about, with the questions that rest on each fact and how they went. */
export function Facts({ test, onOpen }: { test: Test; onOpen: (number: number) => void }) {
  const [onlyAsked, setOnlyAsked] = useState(true);
  const all = test.sheet?.facts.length ?? 0;
  if (!all) return null;
  const asked = factGroups(test, true);
  const askedCount = asked.reduce((sum, group) => sum + group.lines.length, 0);
  const problems = test.sheet?.problems ?? [];
  const shown = onlyAsked ? asked : factGroups(test, false);
  return (
    <section class="facts">
      <header>
        <div>
          <h2>What's true in the account</h2>
          <p class="small">
            Read by code before the test. Each number is a question resting on that fact: green said it, amber left it
            out, red said otherwise.
          </p>
        </div>
        <button type="button" aria-pressed={onlyAsked} onClick={() => setOnlyAsked(true)}>
          Asked about {askedCount}
        </button>
        <button type="button" aria-pressed={!onlyAsked} onClick={() => setOnlyAsked(false)}>
          All {all}
        </button>
      </header>
      {problems.length > 0 && <p class="trouble">Couldn't be read: {problems.join("; ")}</p>}
      {!shown.length && <p class="pending">No question rests on a fact yet.</p>}
      {shown.map(({ about, lines }) => (
        <div key={about} class="fact-group">
          <h3>{about || "All of them"}</h3>
          <ul>
            {lines.map((line) => (
              <Line key={line.fact.key} line={line} onOpen={onOpen} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
