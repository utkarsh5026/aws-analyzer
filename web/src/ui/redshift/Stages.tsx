/** Where queries' time went, as one bar and as rows: waiting in line in red once it's much, the work in the page's colours. */

import { Fragment } from "preact";
import type { WarehousePage } from "../../api/redshift";
import { shareWords, stagesInOrder } from "../../lib/redshift";
import { waitingTone } from "../../lib/redshiftList";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";

const PERCENT = 100;
const WAITING = "QueryWaiting";

function stageColour(page: WarehousePage, key: string, place: number): string {
  if (key === WAITING) return waitingTone(page.numbers.waiting) ? "var(--bad)" : "var(--line-2)";
  const hasWaiting = page.stages.some((stage) => stage.key === WAITING);
  return partColour(place - Number(hasWaiting));
}

export function StageBar({ page }: { page: WarehousePage }) {
  return (
    <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
      {stagesInOrder(page).map((stage, place) => (
        <i
          key={stage.key}
          style={{ width: `${stage.share * PERCENT}%`, background: stageColour(page, stage.key, place) }}
        />
      ))}
    </div>
  );
}

/** A row per stage with its share; at most `most` of them when given. */
export function StageRows({ page, most }: { page: WarehousePage; most?: number }) {
  return (
    <dl class={COST_ROWS}>
      {stagesInOrder(page)
        .slice(0, most)
        .map((stage, place) => (
          <Fragment key={stage.key}>
            <i style={{ background: stageColour(page, stage.key, place) }} />
            <dt>{stage.label}</dt>
            <dd>{shareWords(stage.share)}</dd>
          </Fragment>
        ))}
    </dl>
  );
}
