/**
 * The file panel's Details tab: what the listing already says (name, type, size, when it changed, where it is) at
 * once, then what S3 says about the file (GET /api/s3/details, read when the tab first opens and kept): groups of
 * facts in plain words, each with what it means under it and a mark when it needs noticing, then the file's own
 * metadata and tags as key and value. ↻ in the panel reads it again (`again`).
 */

import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { BrowsedEntry, DetailFact, DetailGroup, ObjectDetails, Pair } from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import { dateTimeWords, fileFacts } from "../../lib/fileDetails";
import { useRead } from "../useRead";

function Value({ fact }: { fact: Pick<DetailFact, "value" | "copies" | "time"> }) {
  const time = fact.time ? dateTimeWords(fact.time) : "";
  return (
    <span class="aa-s3-dv">
      {fact.copies ? <code>{fact.value}</code> : <span>{fact.value}</span>}
      {time ? <span class="aa-s3-dtime">{time}</span> : null}
      {fact.copies && fact.value ? <CopyButton text={fact.value} /> : null}
    </span>
  );
}

function FactRow({ fact }: { fact: DetailFact }) {
  const toneClass = fact.tone ? ` aa-s3-d-${fact.tone}` : "";
  return (
    <div class={`aa-s3-drow${toneClass}`}>
      <dt>{fact.label}</dt>
      <dd>
        <Value fact={fact} />
        {fact.hint ? <span class="aa-s3-dhint">{fact.hint}</span> : null}
      </dd>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class="aa-s3-dgroup" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function ListedFacts({ entry }: { entry: BrowsedEntry }) {
  return (
    <Group title="The file">
      <dl class="aa-s3-dlist">
        {fileFacts(entry).map((fact) => (
          <div class="aa-s3-drow" key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>
              <Value fact={{ value: fact.value, copies: fact.copies ?? false, time: "" }} />
            </dd>
          </div>
        ))}
      </dl>
    </Group>
  );
}

function FactGroup({ group }: { group: DetailGroup }) {
  return (
    <Group title={group.title}>
      <dl class="aa-s3-dlist">
        {group.facts.map((fact) => (
          <FactRow key={fact.label} fact={fact} />
        ))}
      </dl>
    </Group>
  );
}

interface PairsProps {
  title: string;
  pairs: Pair[] | null;
  empty: string;
  note?: string;
}

function Pairs({ title, pairs, empty, note = "" }: PairsProps) {
  const count = pairs?.length ? ` · ${pairs.length}` : "";
  return (
    <Group title={`${title}${count}`}>
      {pairs === null ? <p class="aa-s3-dnote">{note}</p> : null}
      {pairs !== null && !pairs.length ? <p class="aa-s3-dnote">{empty}</p> : null}
      {pairs?.length ? (
        <ul class="aa-s3-pairs">
          {pairs.map((pair) => (
            <li key={pair.key}>
              <span class="aa-s3-pk">{pair.key}</span>
              <span class="aa-s3-pv">{pair.value}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Group>
  );
}

function S3Says({ details }: { details: ObjectDetails }) {
  return (
    <>
      {details.groups.map((group) => (
        <FactGroup key={group.title} group={group} />
      ))}
      <Pairs title="Metadata" pairs={details.metadata} empty="None: it was uploaded without x-amz-meta-* headers." />
      <Pairs title="Tags" pairs={details.tags} empty="No tags." note={details.tags_note} />
    </>
  );
}

function detailsAddress(uri: string): string {
  return `api/s3/details?${new URLSearchParams({ uri })}`;
}

/** Calls `readAgain` when `again` moves on, not when the tab first draws. */
function useReadAgain(again: number, readAgain: () => void) {
  const seen = useRef(again);
  useEffect(() => {
    if (seen.current === again) return;
    seen.current = again;
    readAgain();
  }, [again]);
}

interface DetailsProps {
  entry: BrowsedEntry;
  again: number;
}

/** The Details tab: the listing's facts, then S3's (see the module's docstring). */
export function FileDetails({ entry, again }: DetailsProps) {
  const read = useRead<ObjectDetails>(detailsAddress(entry.uri));
  useReadAgain(again, read.readAgain);
  return (
    <div class="aa-s3-details">
      <ListedFacts entry={entry} />
      {read.data ? <S3Says details={read.data} /> : null}
      {read.reading && !read.data ? (
        <p class="aa-s3-reading" role="status">
          <span class="aa-spin" aria-hidden="true" />
          {`Asking S3 about ${entry.name}…`}
        </p>
      ) : null}
      {read.error ? <p class="aa-status aa-bad">{`S3 couldn't say more about ${entry.name}: ${read.error}`}</p> : null}
    </div>
  );
}
