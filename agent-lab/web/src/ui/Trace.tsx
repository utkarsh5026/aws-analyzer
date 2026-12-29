import { ArrowRight, X } from "lucide-preact";
import type { Place, Slip } from "../api";
import { CAUSES, OWNERS, piecesOf, saidIn, truthBehind } from "../causes";
import { plainQuote } from "../quote";
import type { Item, Test } from "../test";

/** A text with the values that matter in it marked: green for true, red for what the answer says instead. */
function Valued({ text, truth = [], said = [] }: { text: string; truth?: string[]; said?: string[] }) {
  return (
    <>
      {piecesOf(text, truth).map((piece, place) =>
        piece.isValue ? (
          <mark key={place} class="is-true">
            {piece.text}
          </mark>
        ) : (
          piecesOf(piece.text, said).map((part, at) =>
            part.isValue ? (
              <mark key={`${place}-${at}`} class="is-said">
                {part.text}
              </mark>
            ) : (
              part.text
            ),
          )
        ),
      )}
    </>
  );
}

function Link({ isBroken }: { isBroken: boolean }) {
  return (
    <span class={`link${isBroken ? " is-broken" : ""}`}>
      {isBroken ? (
        <X size={16} strokeWidth={3} aria-label="It broke here" />
      ) : (
        <ArrowRight size={16} aria-hidden="true" />
      )}
    </span>
  );
}

interface FoundProps {
  place: Place;
  isTrue: boolean;
  onCall?: (key: string) => void;
}

function Found({ place, isTrue, onCall }: FoundProps) {
  const values = [place.value];
  return (
    <li>
      <code class="found-path">{place.path}</code>
      <p>
        <Valued text={place.holds} truth={isTrue ? values : []} said={isTrue ? [] : values} />
      </p>
      {onCall ? (
        <button type="button" class="found-call" onClick={() => onCall(place.call)} title="Show this call">
          {place.code}
        </button>
      ) : (
        <code class="found-call">{place.code}</code>
      )}
    </li>
  );
}

const orList = (values: string[]) =>
  values.length > 1 ? `${values.slice(0, -1).join(", ")} or ${values.at(-1)}` : values[0];

/** The values its tools never returned, in words; '' when they returned them all. */
function notReturned(slip: Slip): string {
  const absent = [
    ...(slip.truth_at.length ? [] : slip.truth.slice(0, 3)),
    ...(slip.said_at.length ? [] : slip.said.slice(0, 3)),
  ];
  return absent.length ? `Nothing it read holds ${orList(absent)}.` : "";
}

function ToolsSaid({ slip, onCall }: { slip: Slip; onCall: (key: string) => void }) {
  const nothing = notReturned(slip);
  return (
    <>
      <ul class="found">
        {slip.truth_at.map((place) => (
          <Found key={`true-${place.path}-${place.value}`} place={place} isTrue onCall={onCall} />
        ))}
        {slip.said_at.map((place) => (
          <Found key={`said-${place.path}-${place.value}`} place={place} isTrue={false} onCall={onCall} />
        ))}
      </ul>
      {nothing && <p class="nothing">{nothing}</p>}
      {slip.elsewhere && (
        <>
          <p class="nothing">For another question, a tool did return it:</p>
          <ul class="found">
            <Found place={slip.elsewhere} isTrue />
          </ul>
        </>
      )}
    </>
  );
}

function TrueFacts({ slip, item, test }: { slip: Slip; item: Item; test: Test }) {
  const { says, keys } = truthBehind(slip, item, test);
  return (
    <>
      {says && (
        <p>
          <Valued text={says} truth={slip.truth} />
        </p>
      )}
      {(test.sheet?.facts ?? [])
        .filter((fact) => keys.includes(fact.key))
        .map((fact) => (
          <p key={fact.key} class={says ? "small" : ""}>
            {says && "From the fact: "}
            <Valued text={fact.says} truth={slip.truth} />
          </p>
        ))}
    </>
  );
}

/** One slip from the account, through what the agent's tools returned, to what it said, with the link that broke. */
export function Trace(props: { slip: Slip; item: Item; test: Test; isOpen: boolean; onCall: (key: string) => void }) {
  const { slip, item, test, isOpen, onCall } = props;
  const { label, owner, breaks, next } = CAUSES[slip.cause];
  const quote = plainQuote(saidIn(slip, item));
  return (
    <details class={`trace owner-${owner}`} open={isOpen}>
      <summary>
        <b>{label}</b>
        <span class="owner">{OWNERS[owner].name}</span>
        <span class="trace-why">{slip.why}</span>
      </summary>
      {slip.cause !== "no_answer" && (
        <div class="stations">
          <section>
            <h4>True in the account</h4>
            <TrueFacts slip={slip} item={item} test={test} />
          </section>
          <Link isBroken={breaks === "reading"} />
          <section>
            <h4>What its tools returned</h4>
            <ToolsSaid slip={slip} onCall={onCall} />
          </section>
          <Link isBroken={breaks === "saying"} />
          <section>
            <h4>What it said</h4>
            {quote ? (
              <p>
                <Valued text={quote} truth={slip.truth} said={slip.said} />
              </p>
            ) : (
              <p class="nothing">{slip.cause === "unsettled" ? "The marker quoted nothing." : "Nothing about this."}</p>
            )}
          </section>
        </div>
      )}
      <p class="trace-next">{next}</p>
    </details>
  );
}
