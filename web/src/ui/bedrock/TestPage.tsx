/**
 * Bedrock's Test page (#/bedrock_kb/test): what asks many questions at once and says which model and settings answer
 * best, a line per step that opens its command's form.
 */

import { ChevronRight } from "lucide-preact";
import type { Service } from "../../api/types";
import { BEDROCK_CHAT, TEST_GROUPS, TEST_PAGE, type TestGroup } from "../../lib/bedrock";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { HEAD } from "../look";
import { BedrockTabs } from "./BedrockTabs";

const GROUP = "aa-test-group tw:mt-6 tw:border tw:border-line tw:rounded-[14px] tw:bg-surface tw:overflow-hidden";
const LINE = [
  "aa-test-line tw:flex tw:items-center tw:gap-3 tw:py-3 tw:px-4 tw:border-t tw:border-line tw:text-ink",
  "tw:no-underline tw:hover:bg-paper-2/60 tw:[&:focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&:focus-visible]:[outline-offset:-2px]",
].join(" ");

function Group({ group }: { group: TestGroup }) {
  return (
    <section class={GROUP}>
      <h2 class="tw:m-0 tw:py-2.5 tw:px-4 tw:text-[.92rem] tw:font-semibold">{group.title}</h2>
      {group.lines.map((line) => (
        <a key={line.command} class={LINE} href={routeFor(BEDROCK_CHAT, line.command)}>
          <span class="tw:flex-1 tw:min-w-0">
            <span class="tw:block tw:text-[.94rem] tw:font-medium">{line.title}</span>
            <span class="tw:block tw:mt-0.5 tw:text-muted tw:text-[.84rem]">{line.about}</span>
          </span>
          <span class="tw:grid tw:text-muted">
            <Icon of={ChevronRight} alone />
          </span>
        </a>
      ))}
    </section>
  );
}

export function TestPage(_: { service: Service; args: Record<string, string> }) {
  return (
    <>
      <BedrockTabs on={TEST_PAGE} />
      <div class="aa-test tw:max-w-[900px] tw:pt-8">
        <div class={HEAD}>
          <h1>Test your setup</h1>
          <p class="tw:m-0 tw:text-muted">
            Ask many questions at once and see which model and settings answer best. Each question is a Bedrock call.
          </p>
        </div>
        {TEST_GROUPS.map((group) => (
          <Group key={group.title} group={group} />
        ))}
      </div>
    </>
  );
}
