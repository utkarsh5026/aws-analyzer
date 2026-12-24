/**
 * The looks that are a command's report about the folder: copies (duplicates()), old versions (versions()) and what's
 * inside the files (file_details()). The ones that read files' contents say how much first and wait for a click; the
 * click is in the address (`run=1`), so the report comes back with Back or a reload.
 */

import { FileSearch, Play } from "lucide-preact";
import type { Service } from "../../../api/types";
import { pageForCall } from "../../../lib/pages";
import { analyticsRoute, DUPLICATES_LOOK, INSIDE_LOOK } from "../../../lib/s3Analytics";
import { Icon } from "../../Icon";
import { GHOST, QUIET, RUN } from "../../look";
import { ReportTab } from "../../ReportTab";
import type { LookProps } from "./Analytics";
import { AN_CARD } from "./look";

const CHECKSUMS_ONLY = "etag";
const PLAIN = "tw:inline-flex tw:items-center tw:no-underline";
const BUTTONS = "tw:flex tw:flex-wrap tw:gap-2.5";

/** A command's report about the folder, its calls opening their place in the browser. */
export function CommandReport({
  service,
  name,
  formTexts,
}: {
  service: Service;
  name: string;
  formTexts: Record<string, string>;
}) {
  const command = service.commands.find((each) => each.name === name);
  if (!command) return <p class={QUIET}>{`The page doesn't offer ${name}(), which draws this.`}</p>;
  return (
    <ReportTab
      service={service}
      command={command}
      formTexts={formTexts}
      pageFor={(action) => pageForCall(service.key, action)}
    />
  );
}

export function DuplicatesLook({ service, uri, options }: LookProps) {
  if (options.run) {
    const formTexts = options.method ? { uri, method: options.method } : { uri };
    return <CommandReport service={service} name="duplicates" formTexts={formTexts} />;
  }
  return (
    <section class={AN_CARD}>
      <h2>Which files are stored twice?</h2>
      <p>
        Every name below this folder is listed, and files of the same size and checksum are copies. S3's checksum
        depends on how a file was uploaded, so the same file can have two: reading those files settles it.
      </p>
      <div class={BUTTONS}>
        <a class={`${RUN} ${PLAIN}`} href={analyticsRoute(uri, DUPLICATES_LOOK, { run: "1" })}>
          <Icon of={FileSearch} />
          Find copies, reading 10 GB at most
        </a>
        <a
          class={`${GHOST} ${PLAIN}`}
          href={analyticsRoute(uri, DUPLICATES_LOOK, { method: CHECKSUMS_ONLY, run: "1" })}
        >
          Compare checksums only, reading no file
        </a>
      </div>
    </section>
  );
}

export function VersionsLook({ service, uri }: LookProps) {
  return <CommandReport service={service} name="versions" formTexts={{ uri }} />;
}

export function InsideLook({ service, uri, options }: LookProps) {
  if (options.run) return <CommandReport service={service} name="file_details" formTexts={{ uri }} />;
  return (
    <section class={AN_CARD}>
      <h2>What's inside these files?</h2>
      <p>
        A PDF's pages, a table's rows and columns, a picture's size: only the part of each file that says so is read,
        from the first 200 files below this folder and 1 GB at most.
      </p>
      <div class={BUTTONS}>
        <a class={`${RUN} ${PLAIN}`} href={analyticsRoute(uri, INSIDE_LOOK, { run: "1" })}>
          <Icon of={Play} />
          Look inside
        </a>
      </div>
    </section>
  );
}
