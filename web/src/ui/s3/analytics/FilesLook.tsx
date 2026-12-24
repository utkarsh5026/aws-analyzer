/** The files that stand out below a folder: its largest, newest or oldest, a click apart. */

import { ArrowDownWideNarrow, CalendarClock, CalendarPlus } from "lucide-preact";
import type { RankingName } from "../../../api/s3ranked";
import { pageForCall } from "../../../lib/pages";
import { analyticsRoute, FILES_LOOK } from "../../../lib/s3Analytics";
import { type Option, Segments } from "../arrivals/Segments";
import { RankedFiles } from "../RankedFiles";
import type { LookProps } from "./Analytics";

const RANKINGS: Option<RankingName>[] = [
  { value: "largest", label: "Largest", icon: ArrowDownWideNarrow },
  { value: "newest", label: "Newest", icon: CalendarPlus },
  { value: "oldest", label: "Oldest", icon: CalendarClock },
];

export function FilesLook({ service, uri, options }: LookProps) {
  const ranking = RANKINGS.find((each) => each.value === options.ranking)?.value ?? "largest";
  const pick = (value: RankingName) => {
    location.hash = analyticsRoute(uri, FILES_LOOK, { ranking: value, n: options.n ?? "" });
  };
  return (
    <div>
      <Segments label="Which files" options={RANKINGS} value={ranking} onPick={pick} />
      <RankedFiles
        service={service}
        ranking={ranking}
        args={{ uri, n: options.n ?? "" }}
        again={0}
        onAction={(action) => {
          const place = pageForCall(service.key, action);
          if (place) location.hash = place;
        }}
      />
    </div>
  );
}
