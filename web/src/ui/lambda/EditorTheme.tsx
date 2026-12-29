/**
 * The code editor's look, picked by the reader and kept: its theme (lib/editorTheme.ts), which colours the editor and
 * leaves the page around it alone, and how big its code is. `themed` is what an element needs to be drawn in it;
 * ThemeMenu is the button and the panel of themes, each a few lines of code in its own colours. The editor's command
 * list (Ctrl Shift P) shows a theme while it's only pointed at.
 */

import { Check, Minus, Palette, Plus } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { VscSettingsGear } from "react-icons/vsc";
import { BIGGEST_CODE, clampCodeSize, FIRST_CODE_LOOK, SMALLEST_CODE } from "../../lib/codeLook";
import {
  drawnTheme,
  EDITOR_THEMES,
  type EditorTheme,
  editorTheme,
  PAGE_THEME_KEY,
  themeVariables,
} from "../../lib/editorTheme";
import { codeLook, pageTheme, setCodeLook, themePreview } from "../../state";
import { Codicon } from "../editor/codicons";
import { Icon } from "../Icon";

const PANEL = [
  "aa-code-themes tw:absolute tw:z-10 tw:w-[348px] tw:p-3 tw:border",
  "tw:border-line-2 tw:rounded-xl tw:bg-surface tw:text-ink tw:[box-shadow:0_18px_50px_rgb(0_0_0_/_22%)]",
  "tw:[outline:none] tw:[font:.82rem_var(--sans)] tw:motion-safe:[animation:aa-tip-in_.14s_ease-out]",
].join(" ");
const UNDER = "tw:top-[calc(100%_+_6px)] tw:right-0";
const BESIDE = "tw:bottom-0 tw:left-[calc(100%_+_8px)]";
const TILES = [
  "tw:grid tw:grid-cols-2 tw:gap-2 tw:max-h-[min(430px,60vh)] tw:overflow-y-auto tw:[scrollbar-width:thin]",
  "tw:-mx-1 tw:px-1 tw:py-0.5",
].join(" ");
const TILE = [
  "aa-code-theme tw:flex tw:flex-col tw:gap-1.5 tw:p-1.5 tw:border tw:border-line tw:rounded-lg tw:bg-surface",
  "tw:text-ink tw:text-left tw:[font:.78rem_var(--sans)] tw:cursor-pointer tw:hover:border-line-2",
  "tw:aria-pressed:border-accent tw:aria-pressed:[box-shadow:inset_0_0_0_1px_var(--accent)]",
].join(" ");
const PICTURE = [
  "tw:block tw:py-1.5 tw:px-2 tw:border tw:border-line tw:rounded-md tw:bg-surface tw:text-ink tw:overflow-hidden",
  "tw:whitespace-pre tw:[font:10.5px/1.55_var(--mono)]",
].join(" ");
const STEP = [
  "tw:grid tw:place-items-center tw:w-7 tw:h-7 tw:p-0 tw:border tw:border-line-2 tw:rounded-md tw:bg-surface",
  "tw:text-ink tw:cursor-pointer tw:hover:bg-paper-2 tw:disabled:opacity-40 tw:disabled:cursor-default",
].join(" ");
const ANY_THEME = "dark-modern";
const SIZE_VARIABLE = "--aa-code-size";

function themeProps(theme: EditorTheme) {
  return { style: themeVariables(theme), "data-code-theme": theme.kind ?? undefined };
}

/** What an element of the editor takes to be drawn in the reader's theme and size. */
export function themed() {
  const { theme, size } = codeLook.value;
  const { style, ...rest } = themeProps(drawnTheme(themePreview.value || theme, pageTheme.value));
  return { ...rest, style: { ...style, [SIZE_VARIABLE]: `${size}px` } };
}

/** Makes the code a step bigger or smaller. */
export function stepCodeSize(by: number): void {
  setCodeLook({ size: clampCodeSize(codeLook.value.size + by) });
}

/** The page's own colours, read from it: the editor's theme covers them for everything drawn inside the editor. */
function pageColours(): Record<string, string> {
  const page = getComputedStyle(document.documentElement);
  const names = Object.keys(themeVariables(editorTheme(ANY_THEME))).filter((name) => name.startsWith("--"));
  return Object.fromEntries(names.map((name) => [name, page.getPropertyValue(name)]));
}

/** A few lines of code in a theme's own colours. */
function Picture({ theme }: { theme: EditorTheme }) {
  const look =
    theme.key === PAGE_THEME_KEY ? { style: pageColours() } : themeProps(drawnTheme(theme.key, pageTheme.value));
  return (
    <span class={PICTURE} {...look} aria-hidden="true">
      <span class="tw:[color:var(--code-comment)] tw:italic"># load orders</span>
      {"\n"}
      <span class="tw:[color:var(--code-keyword)]">def </span>
      <span class="tw:[color:var(--code-function)]">handler</span>
      <span class="tw:[color:var(--code-variable,inherit)]">(event):</span>
      {"\n  "}
      <span class="tw:[color:var(--code-keyword)]">return </span>
      <span class="tw:[color:var(--code-string)]">"ok"</span>
    </span>
  );
}

function ThemeTile({ theme, isOn }: { theme: EditorTheme; isOn: boolean }) {
  return (
    <button type="button" class={TILE} aria-pressed={isOn} onClick={() => setCodeLook({ theme: theme.key })}>
      <Picture theme={theme} />
      <span class="tw:flex tw:items-center tw:justify-between tw:px-0.5">
        {theme.label}
        {isOn ? <Icon of={Check} alone size={14} /> : null}
      </span>
    </button>
  );
}

function SizePicker() {
  const { size } = codeLook.value;
  return (
    <div class="tw:flex tw:items-center tw:gap-2 tw:mt-3 tw:pt-3 tw:border-t tw:border-line">
      <span class="tw:mr-auto">Code size</span>
      <button
        type="button"
        class={STEP}
        aria-label="Smaller code"
        disabled={size <= SMALLEST_CODE}
        onClick={() => stepCodeSize(-1)}
      >
        <Icon of={Minus} alone size={14} />
      </button>
      <button
        type="button"
        class="aa-code-size tw:w-12 tw:p-0 tw:border-0 tw:[background:none] tw:text-ink tw:[font:inherit] tw:cursor-pointer"
        title="Put the first size back"
        onClick={() => setCodeLook({ size: FIRST_CODE_LOOK.size })}
      >{`${size} px`}</button>
      <button
        type="button"
        class={STEP}
        aria-label="Bigger code"
        disabled={size >= BIGGEST_CODE}
        onClick={() => stepCodeSize(1)}
      >
        <Icon of={Plus} alone size={14} />
      </button>
    </div>
  );
}

/** The button that opens the panel of themes; `class` is the look of the bar it's in, and with `isManage` it's the gear
 * at the foot of the editor's activity bar, the panel beside it. Esc and a click elsewhere close it. */
export function ThemeMenu({ class: look = "", isManage = false }: { class?: string; isManage?: boolean }) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    panel.current?.focus();
    panel.current?.querySelector("[aria-pressed='true']")?.scrollIntoView({ block: "nearest" });
    const pressed = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", pressed, true);
    return () => document.removeEventListener("pointerdown", pressed, true);
  }, [isOpen]);

  const keyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !isOpen) return;
    event.preventDefault();
    setOpen(false);
    button.current?.focus();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc from anything inside closes the panel; its buttons do the rest
    <span class="tw:relative tw:inline-flex" ref={box} onKeyDown={keyDown}>
      <button
        type="button"
        class={look}
        ref={button}
        aria-expanded={isOpen}
        aria-label="Theme"
        title="Theme and code size"
        onClick={() => setOpen(!isOpen)}
      >
        {isManage ? <Codicon of={VscSettingsGear} size={24} /> : <Icon of={Palette} />}
        {isManage ? null : "Theme"}
      </button>
      {isOpen ? (
        <div
          class={`${PANEL} ${isManage ? BESIDE : UNDER}`}
          ref={panel}
          role="dialog"
          aria-label="The editor's theme"
          tabIndex={-1}
        >
          <div class={TILES}>
            {EDITOR_THEMES.map((theme) => (
              <ThemeTile key={theme.key} theme={theme} isOn={theme.key === codeLook.value.theme} />
            ))}
          </div>
          <SizePicker />
        </div>
      ) : null}
    </span>
  );
}
