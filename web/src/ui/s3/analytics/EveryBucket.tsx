/**
 * Every bucket at once: a tile each, as big as what it stores (CloudWatch's daily numbers, so no file is listed) and
 * coloured by the worst thing S3's check says about it, over what needs attention. A tile opens the bucket's analytics.
 */

import { useState } from "preact/hooks";
import type { SizedBucket } from "../../../api/s3looks";
import type { Service } from "../../../api/types";
import { type BucketMeasure, bucketTiles, notSized, troubleOf } from "../../../lib/everyBucket";
import { humanSize } from "../../../lib/progress";
import { analyticsRoute } from "../../../lib/s3Analytics";
import { money } from "../../../lib/s3Plans";
import { NeedsAttention, useAttention } from "../../Attention";
import { OV_ENTER, QUIET } from "../../look";
import { Counted, STRIP, Stat, whole } from "../../overview/Parts";
import { LookFrame } from "./LookFrame";
import { Choices, Panel, Swatch, TOOLS } from "./pieces";
import { useLook } from "./useLook";

const PERCENT = 100;
const MAP_HEIGHT = 260;
const ASPECT = 4.6;
const NAMED_SHARE = 0.02;

const TONE_COLOURS = {
  bad: "color-mix(in srgb, var(--bad) 26%, var(--surface))",
  warn: "color-mix(in srgb, var(--warn) 24%, var(--surface))",
  "": "color-mix(in srgb, var(--ok) 20%, var(--surface))",
};
const TILE = [
  "aa-an-bucket tw:absolute tw:block tw:overflow-hidden tw:py-1.5 tw:px-2 tw:border tw:border-surface tw:rounded-md",
  "tw:text-[.8rem] tw:leading-snug tw:no-underline tw:[&]:text-ink! tw:[&_b]:block tw:[&_b]:font-mono tw:[&_b]:font-semibold",
  "tw:[&_b]:overflow-hidden tw:[&_b]:text-ellipsis tw:[&_b]:whitespace-nowrap tw:[&_small]:text-muted",
  "tw:hover:[outline:2px_solid_var(--accent)] tw:hover:[outline-offset:-2px]",
].join(" ");

function sum(buckets: SizedBucket[], amount: (bucket: SizedBucket) => number | null): number {
  return buckets.reduce((total, bucket) => total + (amount(bucket) ?? 0), 0);
}

function Buckets({ buckets, troubles }: { buckets: SizedBucket[]; troubles: Map<string, "bad" | "warn"> }) {
  const [by, setBy] = useState<BucketMeasure>("size");
  const tiles = bucketTiles(buckets, by, ASPECT);
  const without = notSized(buckets);
  return (
    <>
      <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 0 }}>
        <Stat label="Buckets">
          <dd>
            <Counted value={buckets.length} format={whole} />
          </dd>
        </Stat>
        <Stat label="Stored">
          <dd>
            <Counted value={sum(buckets, (bucket) => bucket.size)} format={humanSize} />
          </dd>
        </Stat>
        <Stat label="Files">
          <dd>
            <Counted value={sum(buckets, (bucket) => bucket.files)} format={whole} />
          </dd>
        </Stat>
        <Stat label="Storage a month">
          <dd>
            <Counted value={sum(buckets, (bucket) => bucket.cost_month)} format={money} />
          </dd>
        </Stat>
      </dl>
      <Panel title="Every bucket by what it stores" note="from CloudWatch, once a day" step={1}>
        <div class={`${TOOLS} tw:mb-2.5`}>
          <Choices
            label="Size by"
            choices={[
              { value: "size", label: "Size" },
              { value: "cost_month", label: "Cost" },
              { value: "files", label: "Files" },
            ]}
            value={by}
            onPick={setBy}
          />
          <span class="tw:flex tw:gap-3.5 tw:ml-auto">
            <Swatch colour={TONE_COLOURS[""]}>nothing to fix</Swatch>
            <Swatch colour={TONE_COLOURS.warn}>needs attention</Swatch>
            {[...troubles.values()].includes("bad") ? <Swatch colour={TONE_COLOURS.bad}>urgent</Swatch> : null}
          </span>
        </div>
        {tiles.length ? (
          <div class="tw:relative tw:rounded-lg tw:bg-paper-2 tw:overflow-hidden" style={{ height: `${MAP_HEIGHT}px` }}>
            {tiles.map(({ bucket, ...tile }) => (
              <a
                key={bucket.name}
                class={TILE}
                href={analyticsRoute(`s3://${bucket.name}/`)}
                title={`${bucket.name}: ${humanSize(bucket.size ?? 0)}, ${whole(bucket.files ?? 0)} files, ${money(bucket.cost_month ?? 0)} a month`}
                style={{
                  left: `${tile.x * PERCENT}%`,
                  top: `${tile.y * PERCENT}%`,
                  width: `${tile.width * PERCENT}%`,
                  height: `${tile.height * PERCENT}%`,
                  background: TONE_COLOURS[troubles.get(bucket.name) ?? ""],
                }}
              >
                {tile.share > NAMED_SHARE ? (
                  <>
                    <b>{bucket.name}</b>
                    <small>{`${humanSize(bucket.size ?? 0)}, ${money(bucket.cost_month ?? 0)} a month`}</small>
                  </>
                ) : null}
              </a>
            ))}
          </div>
        ) : (
          <p class={QUIET}>CloudWatch has no size for these buckets yet: it adds one a day after a bucket is made.</p>
        )}
        {tiles.length && without.length ? (
          <p class={`${QUIET} tw:mb-0`}>
            Not sized yet:{" "}
            {without.map((bucket, index) => (
              <span key={bucket.name}>
                {index ? ", " : ""}
                <a href={analyticsRoute(`s3://${bucket.name}/`)}>{bucket.name}</a>
              </span>
            ))}
          </p>
        ) : null}
      </Panel>
    </>
  );
}

export function EveryBucket({ service }: { service: Service }) {
  const read = useLook<{ buckets: SizedBucket[] }>("buckets", "");
  const check = useAttention(service);
  return (
    <>
      <LookFrame read={read} doing="Sizing every bucket" reads="CloudWatch's daily size of each bucket, no file listed">
        {(page) => <Buckets buckets={page.body.buckets} troubles={troubleOf(check.attention)} />}
      </LookFrame>
      <NeedsAttention service={service} check={check} />
    </>
  );
}
