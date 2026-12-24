/**
 * The bar's Appearance menu: a palette button that opens a panel of pictures. The three modes are small windows in
 * the scheme in use (light, dark, or half of each for the system's), and each colour scheme is a tiny app window in its
 * own colours, light or dark with the page. Under them, a switch turns Nim, the mascot, off. It closes on Esc and on a click outside it.
 */

import { Check, Palette } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { SCHEMES, type Scheme, type SwatchColours } from "../lib/scheme";
import { THEME_CHOICES, type ThemeChoice } from "../lib/theme";
import { chooseScheme, chooseTheme, mascotWanted, scheme, showMascot, themeChoice } from "../state";
import { Icon } from "./Icon";
import { revealFrom } from "./motion";
import { prefersStillness } from "./stillness";
import { useEscape } from "./useEscape";

type Half = "light" | "dark";

const MODE_FACES: Record<ThemeChoice, { words: string; halves: [Half, Half] }> = {
  light: { words: "Light", halves: ["light", "light"] },
  dark: { words: "Dark", halves: ["dark", "dark"] },
  auto: { words: "Match system", halves: ["light", "dark"] },
};

function colourProperties(colours: SwatchColours, suffix: string): Record<string, string> {
  return {
    [`--sw-page${suffix}`]: colours.page,
    [`--sw-surface${suffix}`]: colours.surface,
    [`--sw-accent${suffix}`]: colours.accent,
    [`--sw-ink${suffix}`]: colours.ink,
    [`--sw-paper2${suffix}`]: colours.paper2,
    [`--sw-line${suffix}`]: colours.line,
  };
}

/** A scheme's colours as custom properties, which the stylesheet reads light or dark with the page's theme. */
function swatchStyle(choice: Scheme): Record<string, string> {
  return { ...colourProperties(choice.swatch.light, "-l"), ...colourProperties(choice.swatch.dark, "-d") };
}

function currentScheme(): Scheme {
  return SCHEMES.find((choice) => choice.key === scheme.value) ?? (SCHEMES[0] as Scheme);
}

/** One mode as a window split in two: each half the scheme in use, in that half's light or dark colours. */
function ModeCard({ choice }: { choice: ThemeChoice }) {
  const face = MODE_FACES[choice];
  const isOn = themeChoice.value === choice;
  const current = currentScheme();
  return (
    <button
      type="button"
      class={`aa-ap-choice${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={(event) => revealFrom(event, () => chooseTheme(choice))}
    >
      <span class="aa-ap-pic aa-mode-pic" aria-hidden="true">
        {face.halves.map((half, index) => (
          <span
            key={`${half}-${index === 0 ? "left" : "right"}`}
            class={`aa-mode-half aa-mode-${index === 0 ? "left" : "right"}`}
            style={colourProperties(current.swatch[half], "")}
          >
            <span class="aa-mode-card">
              <span class="aa-tile-line" />
              {index === 0 ? <span class="aa-mode-button" /> : null}
            </span>
          </span>
        ))}
      </span>
      <span class="aa-ap-name">{face.words}</span>
    </button>
  );
}

/** One scheme as a tiny app window: its top bar, side, a card with a line of text and an accent button. */
function SchemeTile({ choice }: { choice: Scheme }) {
  const isOn = scheme.value === choice.key;
  return (
    <button
      type="button"
      class={`aa-ap-choice${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      title={choice.about}
      onClick={(event) => revealFrom(event, () => chooseScheme(choice.key))}
    >
      <span class="aa-ap-pic aa-tile" style={swatchStyle(choice)} aria-hidden="true">
        <span class="aa-tile-bar" />
        <span class="aa-tile-side" />
        <span class="aa-tile-card">
          <span class="aa-tile-line" />
          <span class="aa-tile-button" />
        </span>
        {isOn ? (
          <span class="aa-ap-check">
            <Check size={10} strokeWidth={3.5} />
          </span>
        ) : null}
      </span>
      <span class="aa-ap-name">{choice.label}</span>
    </button>
  );
}

/** The switch for Nim, the mascot: off, Nim goes home (nim/home/) and plain icons say how things went. */
function MascotSwitch() {
  const isOn = mascotWanted.value;
  return (
    <button
      type="button"
      class="aa-ap-switch"
      role="switch"
      aria-checked={isOn}
      onClick={() => showMascot(!isOn, !prefersStillness())}
    >
      <span>
        <span class="aa-ap-switch-name">Cloud mascot</span>
        <span class="aa-ap-switch-about">
          {isOn ? "Turn it off for plain icons and no cartoons" : "Off: plain icons say how things went"}
        </span>
      </span>
      <span class="aa-ap-track" aria-hidden="true" />
    </button>
  );
}

function AppearancePanel({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  return (
    <div class="aa-appearance-panel" role="dialog" aria-label="Appearance">
      <div class="aa-appearance-top">
        <span class="aa-appearance-title">Appearance</span>
        <span class="aa-appearance-kept">Kept in this browser</span>
      </div>
      <fieldset class="aa-ap-group aa-modes" aria-label="Theme">
        {THEME_CHOICES.map((choice) => (
          <ModeCard key={choice} choice={choice} />
        ))}
      </fieldset>
      <p class="aa-appearance-head">Colour scheme</p>
      <fieldset class="aa-ap-group aa-tiles" aria-label="Colours">
        {SCHEMES.map((choice) => (
          <SchemeTile key={choice.key} choice={choice} />
        ))}
      </fieldset>
      <p class="aa-appearance-about">{currentScheme().about}</p>
      <MascotSwitch />
    </div>
  );
}

export function AppearanceMenu() {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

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
        aria-label="Appearance"
        title={`Appearance: ${currentScheme().label}, ${MODE_FACES[themeChoice.value].words.toLowerCase()}`}
        onClick={() => setOpen(!isOpen)}
      >
        <Icon of={Palette} alone size={16} />
      </button>
      {isOpen ? <AppearancePanel onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
