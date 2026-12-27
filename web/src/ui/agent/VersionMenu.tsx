/** Which version of an artifact is open, and the others to go back to, each by what it changed. */

import { Check, ChevronDown } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { AgentPageInfo } from "../../api/agent";
import { versionWords } from "../../lib/artifacts";
import { POP } from "../chat/Popup";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { useEscape } from "../useEscape";
import { useOutsidePress } from "../useOutsidePress";

const MENU = `aa-version-menu ${POP} tw:right-0 tw:top-[calc(100%_+_6px)] tw:w-[280px] tw:max-h-[320px] tw:overflow-auto tw:p-1.5`;
const LINE = [
  "tw:grid tw:grid-cols-[minmax(0,1fr)_20px] tw:items-center tw:w-full tw:py-2 tw:px-3 tw:rounded-lg tw:border-0",
  "tw:[background:none] tw:text-left tw:cursor-pointer tw:text-ink tw:[&:is(html_*)]:[font:inherit]",
  "tw:hover:bg-accent-soft",
].join(" ");

interface Versions {
  page: AgentPageInfo;
  versions: AgentPageInfo[];
  onOpen: (page: AgentPageInfo) => void;
}

function VersionList({ page, versions, onOpen, onClose }: Versions & { onClose: () => void }) {
  useEscape(onClose);
  return (
    <div class={MENU}>
      {versions.map((each) => (
        <button
          key={each.id}
          type="button"
          class={LINE}
          aria-current={each.id === page.id}
          onClick={() => {
            onClose();
            onOpen(each);
          }}
        >
          <span class="tw:font-medium">Version {each.version}</span>
          <span class="tw:row-span-2 tw:text-accent">{each.id === page.id ? <Icon of={Check} alone /> : null}</span>
          <span class="tw:text-muted tw:text-[.86rem]">{versionWords(each)}</span>
        </button>
      ))}
    </div>
  );
}

export function VersionMenu(shown: Versions) {
  const [isOpen, setIsOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = () => setIsOpen(false);
  useOutsidePress(box, isOpen, close);
  return (
    <div ref={box} class="aa-versions tw:relative tw:flex-none">
      <button type="button" class={GHOST} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <span class="tw:mr-1.5">
          Version {shown.page.version} of {shown.versions[0]?.version ?? shown.page.version}
        </span>
        <Icon of={ChevronDown} />
      </button>
      {isOpen ? <VersionList {...shown} onClose={close} /> : null}
    </div>
  );
}
