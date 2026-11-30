/**
 * The bar's Appearance menu: a button showing the colour scheme in use, which opens a panel with the light / dark /
 * system switch and a preview card per scheme. It closes on a pick outside it, on Esc and on a click elsewhere.
 */

import { Check, ChevronDown, type LucideIcon, Monitor, Moon, Sun } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { SCHEMES, type Scheme } from "../lib/scheme";
import { THEME_CHOICES, type ThemeChoice } from "../lib/theme";
import { chooseScheme, chooseTheme, scheme, themeChoice } from "../state";
import { Icon } from "./Icon";
import { useEscape } from "./useEscape";

const THEME_FACES: Record<ThemeChoice, { words: string; icon: LucideIcon }> = {
  light: { words: "Light", icon: Sun },
  dark: { words: "Dark", icon: Moon },
  auto: { words: "Auto", icon: Monitor },
};

/** A scheme's colours as custom properties, which the stylesheet picks light or dark from with the page's theme. */
function swatchStyle(choice: Scheme): Record<string, string> {
  const { light, dark } = choice.swatch;
  return {
    "--sw-page-l": light.page,
    "--sw-surface-l": light.surface,
    "--sw-accent-l": light.accent,
    "--sw-ink-l": light.ink,
    "--sw-page-d": dark.page,
    "--sw-surface-d": dark.surface,
    "--sw-accent-d": dark.accent,
    "--sw-ink-d": dark.ink,
  };
}

/** A small picture of a page in the scheme: its paper, a card, a line of text and the accent. */
function Swatch({ of: choice }: { of: Scheme }) {
  return (
    <span class="aa-swatch" style={swatchStyle(choice)} aria-hidden="true">
      <span class="aa-swatch-card">
        <span class="aa-swatch-line" />
        <span class="aa-swatch-line aa-swatch-short" />
      </span>
      <span class="aa-swatch-accent" />
    </span>
  );
}

function ThemeSwitch() {
  return (
    <fieldset class="aa-seg aa-mode" aria-label="Theme">
      {THEME_CHOICES.map((choice) => {
        const face = THEME_FACES[choice];
        const isOn = themeChoice.value === choice;
        return (
          <button
            key={choice}
            type="button"
            class={isOn ? "aa-on" : ""}
            aria-pressed={isOn}
            onClick={() => chooseTheme(choice)}
          >
            <Icon of={face.icon} size={14} />
            {face.words}
          </button>
        );
      })}
    </fieldset>
  );
}

function SchemeChoices() {
  return (
    <fieldset class="aa-schemes" aria-label="Colours">
      {SCHEMES.map((choice) => {
        const isOn = scheme.value === choice.key;
        return (
          <button
            key={choice.key}
            type="button"
            aria-pressed={isOn}
            class={`aa-scheme-choice${isOn ? " aa-on" : ""}`}
            title={choice.about}
            onClick={() => chooseScheme(choice.key)}
          >
            <Swatch of={choice} />
            <span class="aa-scheme-words">
              <span class="aa-scheme-name">{choice.label}</span>
              <span class="aa-scheme-about">{choice.about}</span>
            </span>
            {isOn ? <Icon of={Check} alone size={14} /> : null}
          </button>
        );
      })}
    </fieldset>
  );
}

function AppearancePanel({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  return (
    <div class="aa-appearance-panel" role="dialog" aria-label="Appearance">
      <p class="aa-appearance-head">Mode</p>
      <ThemeSwitch />
      <p class="aa-appearance-head">Colours</p>
      <SchemeChoices />
    </div>
  );
}

export function AppearanceMenu() {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const current = SCHEMES.find((choice) => choice.key === scheme.value) ?? (SCHEMES[0] as Scheme);

  useEffect(() => {
    if (!isOpen) return;
    const clickedOutside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", clickedOutside);
    return () => document.removeEventListener("pointerdown", clickedOutside);
  }, [isOpen]);

  return (
    <div class="aa-appearance" ref={box}>
      <button
        type="button"
        class={`aa-appearance-button${isOpen ? " aa-on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        title="Appearance: mode and colours"
        onClick={() => setOpen(!isOpen)}
      >
        <Swatch of={current} />
        <span>{current.label}</span>
        <Icon of={THEME_FACES[themeChoice.value].icon} alone size={14} />
        <Icon of={ChevronDown} alone size={14} />
      </button>
      {isOpen ? <AppearancePanel onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
