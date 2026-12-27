/**
 * The Design button over an artifact: its style, as a small drawing of each, and its accent colour. A pick redraws the
 * page at once (nothing is asked of the agent), and new pages start with it.
 */

import { Palette } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { AgentPageInfo } from "../../api/agent";
import { ACCENTS, designFor, PAGE_STYLES, type PageDesign, styleOf, takesAccent } from "../../lib/pageDesign";
import { pageDesigns, pickDesign } from "../../state";
import { POP } from "../chat/Popup";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { useEscape } from "../useEscape";
import { useOutsidePress } from "../useOutsidePress";
import { StyleDrawing } from "./StyleDrawing";

const MENU = `aa-design-menu ${POP} tw:right-0 tw:top-[calc(100%_+_6px)] tw:w-[min(380px,calc(100vw_-_40px))] tw:p-3`;
const STYLE = [
  "aa-page-style tw:block tw:w-full tw:p-1 tw:pb-1.5 tw:rounded-[10px] tw:border-2 tw:border-transparent",
  "tw:[background:none] tw:text-ink tw:text-left tw:cursor-pointer tw:[&:is(html_*)]:[font:inherit]",
  "tw:hover:bg-paper-2 tw:aria-pressed:border-accent",
].join(" ");
const PICTURE = "tw:block tw:rounded-md tw:overflow-hidden tw:border tw:border-line tw:leading-none";
const DOT = [
  "tw:w-7 tw:h-7 tw:p-0 tw:rounded-full tw:border-0 tw:cursor-pointer tw:[background:var(--dot)]",
  "tw:aria-pressed:[box-shadow:0_0_0_2px_var(--surface),0_0_0_4px_var(--dot)]",
].join(" ");
const ANY_COLOUR = [
  "tw:relative tw:w-7 tw:h-7 tw:rounded-full tw:cursor-pointer",
  "tw:[background:conic-gradient(#c01f2e,#c98a12,#2f7d3b,#0a7480,#2346e0,#8a2f7b,#c01f2e)]",
  "tw:focus-within:[outline:2px_solid_var(--accent)] tw:focus-within:outline-offset-2",
  "tw:[&.aa-on]:[box-shadow:0_0_0_2px_var(--surface),0_0_0_4px_var(--dot)]",
].join(" ");

interface Picking {
  design: PageDesign;
  onPick: (design: PageDesign) => void;
}

function Accents({ design, onPick }: Picking) {
  const pickAccent = (accent: string) => onPick({ ...design, accent });
  const own = styleOf(design).accent;
  const others = ACCENTS.filter((each) => each.colour !== own);
  const choices = [
    { accent: "", colour: own, title: "The style's own colour" },
    ...others.map((each) => ({ ...each, accent: each.colour })),
  ];
  const isOther = design.accent !== "" && !ACCENTS.some((each) => each.colour === design.accent);
  return (
    <fieldset class="tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:m-0 tw:mt-3 tw:p-1 tw:border-0">
      <legend class="tw:sr-only">Accent colour</legend>
      {choices.map(({ accent, colour, title }) => (
        <button
          key={accent}
          type="button"
          class={DOT}
          style={{ "--dot": colour }}
          title={title}
          aria-label={title}
          aria-pressed={design.accent === accent}
          onClick={() => pickAccent(accent)}
        />
      ))}
      <label
        class={`${ANY_COLOUR}${isOther ? " aa-on" : ""}`}
        style={{ "--dot": design.accent || own }}
        title="Any colour"
      >
        <input
          type="color"
          class="tw:absolute tw:inset-0 tw:w-full tw:h-full tw:opacity-0 tw:cursor-pointer"
          aria-label="Any colour"
          value={design.accent || own}
          onInput={(event) => pickAccent(event.currentTarget.value.toLowerCase())}
        />
      </label>
    </fieldset>
  );
}

function DesignPicker({ design, onPick, onClose }: Picking & { onClose: () => void }) {
  useEscape(onClose);
  return (
    <div class={MENU}>
      <fieldset class="tw:grid tw:grid-cols-3 tw:gap-2 tw:m-0 tw:p-0 tw:border-0">
        <legend class="tw:sr-only">Style</legend>
        {PAGE_STYLES.map((style) => (
          <button
            key={style.key}
            type="button"
            class={STYLE}
            aria-pressed={design.style === style.key}
            onClick={() => onPick({ ...design, style: style.key })}
          >
            <span class={PICTURE}>
              <StyleDrawing style={style.key} />
            </span>
            <span class="tw:block tw:mt-1 tw:px-0.5 tw:text-[.88rem] tw:font-medium">{style.title}</span>
          </button>
        ))}
      </fieldset>
      <p class="tw:m-0 tw:mt-2.5 tw:px-1 tw:text-muted tw:text-[.88rem]" aria-live="polite">
        {styleOf(design).about} New pages start with it too.
      </p>
      {takesAccent(design) ? <Accents design={design} onPick={onPick} /> : null}
    </div>
  );
}

export function DesignMenu({ page }: { page: AgentPageInfo }) {
  const [isOpen, setIsOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = () => setIsOpen(false);
  useOutsidePress(box, isOpen, close);
  return (
    <div ref={box} class="aa-design tw:relative tw:flex-none">
      <button type="button" class={GHOST} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <Icon of={Palette} />
        Design
      </button>
      {isOpen ? (
        <DesignPicker
          design={designFor(page, pageDesigns.value)}
          onPick={(design) => pickDesign(page, design)}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
