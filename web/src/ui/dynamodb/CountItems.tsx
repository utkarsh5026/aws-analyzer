/**
 * The exact count of a table's items (or an index's, or those a filter keeps), beside what the Items tab read. DynamoDB
 * only counts by reading every item, so the first click says what that takes and the second one counts.
 */

import { Hash, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { TablePage } from "../../api/dynamodb";
import { filtersText, type ItemsQuery } from "../../lib/tablePage";
import { countWordsOf, foundWords, wholeReadWords } from "../../lib/tableReads";
import { Icon } from "../Icon";
import { GHOST, QUIET, RUN } from "../look";
import { ReadProgress } from "./DeepRead";
import { useTableRead } from "./useTableRead";

/** The Items tab's count, for what `query` reads. */
export function CountItems({ page, query }: { page: TablePage; query: ItemsQuery }) {
  const [isAsking, setAsking] = useState(false);
  const read = useTableRead();
  const path = page.paths.find((each) => each.index === query.index);
  const isFiltered = query.filters.length > 0;
  const count = () => {
    setAsking(false);
    read.start({ kind: "count", table: page.table.name, index: query.index, where: filtersText(query.filters) });
  };
  if (read.isReading) return <ReadProgress read={read} />;
  if (isAsking)
    return (
      <fieldset
        class="aa-ddb-count tw:inline-flex tw:items-center tw:gap-2 tw:m-0 tw:p-0 tw:border-0"
        aria-label="Count every item"
      >
        <span class={QUIET}>
          {`Counting reads every item: ${wholeReadWords(page.table, path?.items ?? null, path?.size_bytes ?? null)}.`}
        </span>
        <button type="button" class={`${RUN} tw:[&]:py-1 tw:[&]:px-3`} onClick={count}>
          Count
        </button>
        <button type="button" class={GHOST} aria-label="Don't count" onClick={() => setAsking(false)}>
          <Icon of={X} alone />
        </button>
      </fieldset>
    );
  return (
    <span class="aa-ddb-count tw:inline-flex tw:items-center tw:gap-2">
      {read.found ? (
        <b class="aa-ddb-counted tw:font-semibold tw:text-[.88rem]" role="status" title={foundWords(read.found)}>
          {countWordsOf(read.found, isFiltered)}
        </b>
      ) : null}
      {read.error ? <span class="tw:text-bad tw:text-[.85rem]">{read.error}</span> : null}
      <button
        type="button"
        class={`${GHOST} tw:inline-flex tw:items-center tw:gap-1.5`}
        title={isFiltered ? "How many items match, exactly" : "How many items there are, exactly"}
        onClick={() => setAsking(true)}
      >
        <Icon of={Hash} />
        {read.found ? "Count again" : isFiltered ? "Count all that match" : "Count them all"}
      </button>
    </span>
  );
}
