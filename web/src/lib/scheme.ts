/**
 * The page's colour schemes: each is a set of colours for light and dark (styles/schemes.css), picked in the top bar's
 * Appearance menu beside the light / dark switch and kept in the browser. White is the default:
 * colour there is kept for problems, health and the services' own icons.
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
  /** The page's second paper, for the preview's top bar and side. */
  paper2: string;
  /** Borders. */
  line: string;
}

type Colours = [page: string, surface: string, accent: string, ink: string, paper2: string, line: string];

function swatch(light: Colours, dark: Colours): Scheme["swatch"] {
  const colours = ([page, surface, accent, ink, paper2, line]: Colours): SwatchColours => ({
    page,
    surface,
    accent,
    ink,
    paper2,
    line,
  });
  return { light: colours(light), dark: colours(dark) };
}

export const SCHEMES: Scheme[] = [
  {
    key: "white",
    label: "White",
    about: "White paper and ink; colour only for problems",
    swatch: swatch(
      ["#ffffff", "#ffffff", "#14201c", "#14201c", "#e9eeeb", "#c3cdc8"],
      ["#111816", "#151d1a", "#e6ece9", "#e6ece9", "#22302b", "#394842"],
    ),
  },
  {
    key: "terracotta",
    label: "Terracotta",
    about: "Warm paper and a terracotta accent, as the guides",
    swatch: swatch(
      ["#f6f1e9", "#fffdf9", "#a85a26", "#2b2622", "#efe7db", "#e1d6c6"],
      ["#24201c", "#2d2823", "#e3a56c", "#ece4d9", "#36302a", "#4a4239"],
    ),
  },
  {
    key: "graphite",
    label: "Graphite",
    about: "Cool greys and a signal orange",
    swatch: swatch(
      ["#f3f4f6", "#ffffff", "#c2410c", "#1b1f27", "#e8eaee", "#d3d7de"],
      ["#121418", "#1c2027", "#ff8a3d", "#e7eaee", "#22262e", "#343a45"],
    ),
  },
  {
    key: "teal",
    label: "Deep teal",
    about: "Calm and technical; warm colours only for problems",
    swatch: swatch(
      ["#f2f6f6", "#ffffff", "#0e6b66", "#14272a", "#e4eded", "#c9d7d7"],
      ["#0d1718", "#152427", "#46d1c4", "#e2eeee", "#1b2d30", "#2c4447"],
    ),
  },
  {
    key: "indigo",
    label: "Indigo night",
    about: "Violet-tinted greys and an indigo accent",
    swatch: swatch(
      ["#f5f5fa", "#ffffff", "#4f46e5", "#1c1b2e", "#e9e9f4", "#d4d3e6"],
      ["#0f0f1c", "#19192e", "#a5a1ff", "#e8e8f5", "#1f1f38", "#353452"],
    ),
  },
  {
    key: "mono",
    label: "Mono",
    about: "Greys only; colour means bad, warning or OK",
    swatch: swatch(
      ["#fafafa", "#ffffff", "#161616", "#161616", "#efefef", "#d6d6d6"],
      ["#0e0e0e", "#1a1a1a", "#f1f1f1", "#f1f1f1", "#222222", "#383838"],
    ),
  },
  {
    key: "moss",
    label: "Moss",
    about: "Stone paper and a moss-green accent",
    swatch: swatch(
      ["#f4f3ee", "#fdfdf9", "#4d6b35", "#23261f", "#e8e7de", "#d2d0c3"],
      ["#181a15", "#22251e", "#a9c98a", "#e9eadf", "#2a2e25", "#3d4236"],
    ),
  },
  {
    key: "nordic",
    label: "Nordic steel",
    about: "Cool paper and a muted steel blue",
    swatch: swatch(
      ["#f3f5f8", "#ffffff", "#2f5d8a", "#1a2433", "#e5eaf0", "#cdd5e0"],
      ["#0f141b", "#18202b", "#8cb8e8", "#e3e9f1", "#1f2935", "#2f3d50"],
    ),
  },
  {
    key: "plum",
    label: "Plum",
    about: "Blush-grey paper and a plum accent",
    swatch: swatch(
      ["#f7f3f7", "#ffffff", "#7b3f86", "#2a1f2b", "#ede5ee", "#d8cddb"],
      ["#17121a", "#211a26", "#d9a4e3", "#efe6f0", "#2b2230", "#3f3445"],
    ),
  },
  {
    key: "lagoon",
    label: "Lagoon",
    about: "Clear water blues, brighter than Nordic steel",
    swatch: swatch(
      ["#f1f6f8", "#ffffff", "#0a6f8f", "#102a33", "#e2edf1", "#c4d6dd"],
      ["#0b1519", "#13222a", "#5cc8ee", "#e0eef3", "#182a31", "#29424c"],
    ),
  },
  {
    key: "rosewood",
    label: "Rosewood",
    about: "Warm paper and a wine-red accent",
    swatch: swatch(
      ["#f8f3f2", "#fffdfc", "#8c2f4b", "#2b1d20", "#efe5e4", "#dccecd"],
      ["#1a1214", "#261b1f", "#f0a3b8", "#f2e6e8", "#302226", "#463439"],
    ),
  },
  {
    key: "contrast",
    label: "High contrast",
    about: "Pure white or black and darker borders; every colour passes WCAG AAA",
    swatch: swatch(
      ["#ffffff", "#ffffff", "#0039b3", "#000000", "#eeeeee", "#4d4d4d"],
      ["#000000", "#0a0a0a", "#8cc8ff", "#ffffff", "#1a1a1a", "#b0b0b0"],
    ),
  },
];

export const DEFAULT_SCHEME = "white";

/** A kept scheme read back: anything that isn't one is the default. */
export function schemeFrom(text: string | null): string {
  return SCHEMES.find((scheme) => scheme.key === text)?.key ?? DEFAULT_SCHEME;
}
