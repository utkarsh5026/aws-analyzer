/**
 * A table's Query tab, "how do I get the items I need?": asked in words or with a query to check (WordsSide, an agent),
 * or by picking fields (FieldsSide, no model), and answered by the same card either way. With no model set up it opens on
 * the fields, which always work.
 */

import { useRef } from "preact/hooks";
import type { TablePage } from "../../api/dynamodb";
import { advisorRoute, needOf } from "../../lib/queryAdvisor";
import { type AskMode, askModeOf, CHECK_MODE, FIELDS_MODE, WORDS_MODE, writerRoute } from "../../lib/queryWriter";
import type { Route } from "../../lib/route";
import { FieldsSide } from "./FieldsSide";
import { useWriter, type Writer } from "./useWriter";
import { WordsSide } from "./WordsSide";

/** The way to ask that the address names, else words when there's a model or a conversation, else fields. */
function modeFor(args: Record<string, string>, { setup, turns }: Writer): AskMode {
  const isWithoutModel = setup !== null && !setup.model.ready && !turns.length;
  return askModeOf(args) || (isWithoutModel ? FIELDS_MODE : WORDS_MODE);
}

export function QueryTab({ page, route }: { page: TablePage; route: Route }) {
  const { name } = page.table;
  const writer = useWriter(name);
  const mode = modeFor(route.args, writer);
  const need = needOf(route.args);
  const lastNeed = useRef(need);
  if (need.known.length) lastNeed.current = need;

  const pick = (next: AskMode) =>
    location.replace(next === FIELDS_MODE ? advisorRoute(name, lastNeed.current) : writerRoute(name, next));
  if (mode === FIELDS_MODE) {
    return <FieldsSide page={page} need={need} hasModel={Boolean(writer.setup?.model.ready)} onMode={pick} />;
  }
  return <WordsSide page={page} writer={writer} isCheck={mode === CHECK_MODE} onMode={pick} />;
}
