/**
 * A payload as it's best read: its parts, a traceback's frames, a picture, or, for one that can't or shouldn't be opened,
 * why, with its text as it was written.
 */

import type { ComponentChildren } from "preact";
import { DEEPEST, OPENED_MOST } from "../../lib/payload/detect";
import { isMap, type Payload, type Plain } from "../../lib/payload/types";
import { counted, momentOf } from "../../lib/payload/words";
import { humanSize } from "../../lib/progress";
import { PlainText, SourceLines } from "./Lines";
import { Trace } from "./Trace";
import { type Notes, Parts } from "./Tree";

const MINUTE = 60;
const REPEATED_SAID = 5;

function Lead({ says, isBad = false, children }: { says: string; isBad?: boolean; children?: ComponentChildren }) {
  return (
    <p class="tw:m-0 tw:mb-3 tw:max-w-[74ch] tw:font-sans tw:text-[.88rem]">
      <strong class={`tw:font-semibold${isBad ? " tw:text-bad" : ""}`}>{says}</strong> {children}
    </p>
  );
}

function BrokenJson({ payload }: { payload: Payload }) {
  const { line = 1, isCut = false } = payload.broken ?? {};
  const says = isCut ? `This JSON stops at line ${line}, before it's closed.` : `This JSON goes wrong on line ${line}.`;
  return (
    <>
      <Lead says={says} isBad>
        {isCut
          ? `${counted(payload.text.length, "character")} were saved, so what wrote it probably cut it at a length limit.`
          : "Something there isn't valid JSON, so json.loads refuses all of it."}
      </Lead>
      <SourceLines payload={payload} marked={line} />
    </>
  );
}

function Picture({ picture }: { picture: NonNullable<Payload["picture"]> }) {
  return (
    <figure class="tw:m-0">
      <img
        class="tw:block tw:max-w-full tw:max-h-[60vh] tw:min-w-24 tw:border tw:border-line tw:bg-paper"
        alt="What this attribute holds"
        src={picture.source}
      />
      <figcaption class="tw:mt-1.5 tw:text-[.82rem] tw:text-muted">
        {`${picture.format}, ${humanSize(picture.size)}`}
      </figcaption>
    </figure>
  );
}

function minutesOf(claims: Record<string, Plain>): number | null {
  const { iat, exp } = claims;
  return typeof iat === "number" && typeof exp === "number" ? Math.round((exp - iat) / MINUTE) : null;
}

function TokenLead({ claims }: { claims: Plain | undefined }) {
  if (!isMap(claims)) return null;
  const who = typeof claims.sub === "string" ? `Signed for ${claims.sub}` : "A signed token";
  const minutes = minutesOf(claims);
  const ends = momentOf(claims.exp ?? null);
  return (
    <Lead says={`${who}${minutes === null ? "" : `, good for ${counted(minutes, "minute")}`}.`}>
      {ends ? `Its time ends ${ends}. ` : ""}
      The signature isn't checked here.
    </Lead>
  );
}

function RepeatedNote({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <Lead says="Written twice:">
      {`${names.slice(0, REPEATED_SAID).join(", ")}. Only the last one counts; Source has both.`}
    </Lead>
  );
}

/** Why a payload isn't opened, over what there is to show of it. */
function Unopened({ payload }: { payload: Payload }) {
  const { kind, text, levels = 0, grew } = payload;
  if (kind === "deep")
    return (
      <>
        <Lead says={`${counted(levels, "level")} deep, so it's shown as it was written.`}>
          {`Past ${DEEPEST} levels a tree is all indent. Something that deep is usually a loop in what wrote it.`}
        </Lead>
        <PlainText text={text} />
      </>
    );
  if (kind === "guarded")
    return (
      <>
        <Lead says="This XML defines entities of its own, so it's shown as written.">
          A few lines of them can unfold into gigabytes, so none are followed.
        </Lead>
        <PlainText text={text} />
      </>
    );
  return (
    <>
      <Lead says={`This opens to more than ${humanSize(OPENED_MOST)}, so it wasn't opened whole.`} isBad>
        {`Only ${humanSize(grew?.stored ?? 0)} is stored. Its start:`}
      </Lead>
      {text.trim() ? <PlainText text={text} /> : <span class="tw:text-muted">only spaces</span>}
    </>
  );
}

const UNOPENED = new Set(["deep", "guarded", "packed"]);

interface PayloadLookProps {
  payload: Payload;
  level?: number;
  notes?: Notes;
}

export function PayloadLook({ payload, level = 0, notes }: PayloadLookProps) {
  const { kind, text, value, picture } = payload;
  if (UNOPENED.has(kind)) return <Unopened payload={payload} />;
  if (kind === "trace") return <Trace text={text} />;
  if (picture) return <Picture picture={picture} />;
  if (kind === "broken") return <BrokenJson payload={payload} />;
  if (kind === "binary")
    return <Lead says={`${humanSize((text.length * 3) / 4)} of bytes`}>in no format known here.</Lead>;
  if (value === undefined) return <PlainText text={text} />;
  return (
    <>
      {kind === "jwt" && isMap(value) ? <TokenLead claims={value.claims} /> : null}
      <RepeatedNote names={payload.repeated ?? []} />
      {payload.isMixed ? (
        <Lead says="Some of its text sits between its tags.">Source shows that text in its place.</Lead>
      ) : null}
      <Parts payload={payload} path={[]} value={value} level={level} {...(notes ? { notes } : {})} />
    </>
  );
}
