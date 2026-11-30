/**
 * The page's colour schemes: each is a set of colours for light and dark (styles/schemes.css), picked in the top bar
 * beside the light / dark switch and kept in the browser. Terracotta is the guides' own look, and the default.
 */

export interface Scheme {
  key: string;
  label: string;
  /** What the picker says about it. */
  about: string;
  /** The colours its preview in the picker is drawn with, light and dark: the same as styles/schemes.css's. */
  swatch: { light: SwatchColours; dark: SwatchColours };
}

export interface SwatchColours {
  page: string;
  surface: string;
  accent: string;
  ink: string;
}

type Colours = [page: string, surface: string, accent: string, ink: string];

function swatch(light: Colours, dark: Colours): Scheme["swatch"] {
  const colours = ([page, surface, accent, ink]: Colours): SwatchColours => ({ page, surface, accent, ink });
  return { light: colours(light), dark: colours(dark) };
}

export const SCHEMES: Scheme[] = [
  {
    key: "terracotta",
    label: "Terracotta",
    about: "Warm paper and a terracotta accent, as the guides",
    swatch: swatch(["#f6f1e9", "#fffdf9", "#a85a26", "#2b2622"], ["#24201c", "#2d2823", "#e3a56c", "#ece4d9"]),
  },
  {
    key: "graphite",
    label: "Graphite",
    about: "Cool greys and a signal orange",
    swatch: swatch(["#f3f4f6", "#ffffff", "#c2410c", "#1b1f27"], ["#121418", "#1c2027", "#ff8a3d", "#e7eaee"]),
  },
  {
    key: "teal",
    label: "Deep teal",
    about: "Calm and technical; warm colours only for problems",
    swatch: swatch(["#f2f6f6", "#ffffff", "#0e6b66", "#14272a"], ["#0d1718", "#152427", "#46d1c4", "#e2eeee"]),
  },
  {
    key: "indigo",
    label: "Indigo night",
    about: "Violet-tinted greys and an indigo accent",
    swatch: swatch(["#f5f5fa", "#ffffff", "#4f46e5", "#1c1b2e"], ["#0f0f1c", "#19192e", "#a5a1ff", "#e8e8f5"]),
  },
  {
    key: "mono",
    label: "Mono",
    about: "Greys only; colour means bad, warning or OK",
    swatch: swatch(["#fafafa", "#ffffff", "#161616", "#161616"], ["#0e0e0e", "#1a1a1a", "#f1f1f1", "#f1f1f1"]),
  },
  {
    key: "moss",
    label: "Moss",
    about: "Stone paper and a moss-green accent",
    swatch: swatch(["#f4f3ee", "#fdfdf9", "#4d6b35", "#23261f"], ["#181a15", "#22251e", "#a9c98a", "#e9eadf"]),
  },
  {
    key: "nordic",
    label: "Nordic steel",
    about: "Cool paper and a muted steel blue",
    swatch: swatch(["#f3f5f8", "#ffffff", "#2f5d8a", "#1a2433"], ["#0f141b", "#18202b", "#8cb8e8", "#e3e9f1"]),
  },
];

export const DEFAULT_SCHEME = "terracotta";

/** A kept scheme read back: anything that isn't one is the default. */
export function schemeFrom(text: string | null): string {
  return SCHEMES.find((scheme) => scheme.key === text)?.key ?? DEFAULT_SCHEME;
}
