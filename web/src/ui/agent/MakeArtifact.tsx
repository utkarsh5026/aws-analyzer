/** Under an answer: a button that has the agent make a page of it, and the kinds of page to pick from. */

import { ChevronDown, PanelsTopLeft } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { AgentTurn } from "../../api/agent";
import { type ArtifactKind, kindsFor } from "../../lib/artifacts";
import { POP } from "../chat/Popup";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { useEscape } from "../useEscape";
import { useOutsidePress } from "../useOutsidePress";

const MENU = `aa-make-menu ${POP} tw:left-0 tw:bottom-[calc(100%_+_6px)] tw:w-[310px] tw:p-1.5`;
const KIND = [
  "tw:block tw:w-full tw:py-2 tw:px-3 tw:rounded-lg tw:border-0 tw:[background:none] tw:text-left tw:cursor-pointer",
  "tw:text-ink tw:[&:is(html_*)]:[font:inherit] tw:hover:bg-accent-soft",
].join(" ");

/** The kinds of page, each asked for with a click. */
function Kinds({
  turn,
  onPick,
  onClose,
}: {
  turn: AgentTurn;
  onPick: (kind: ArtifactKind) => void;
  onClose: () => void;
}) {
  useEscape(onClose);
  return (
    <div class={MENU}>
      {kindsFor(turn).map(({ kind, title, about }) => (
        <button key={kind} type="button" class={KIND} onClick={() => onPick(kind)}>
          <span class="tw:block tw:font-medium">{title}</span>
          <span class="tw:block tw:text-muted tw:text-[.86rem]">{about}</span>
        </button>
      ))}
    </div>
  );
}

export function MakeArtifact({ turn, onMake }: { turn: AgentTurn; onMake: (kind: ArtifactKind) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setIsOpen(false);
  useOutsidePress(box, isOpen, close);
  return (
    <div ref={box} class="aa-make tw:relative tw:w-fit tw:mt-6">
      <button ref={button} type="button" class={GHOST} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <Icon of={PanelsTopLeft} />
        <span class="tw:mr-1.5">Make an artifact</span>
        <Icon of={ChevronDown} />
      </button>
      {isOpen ? (
        <Kinds
          turn={turn}
          onPick={(kind) => {
            close();
            onMake(kind);
          }}
          onClose={() => {
            close();
            button.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
}
