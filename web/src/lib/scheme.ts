/**
 * The page's colour schemes: each is a set of colours for light and dark (styles/schemes.css), picked in the top bar
 * beside the light / dark switch and kept in the browser. Terracotta is the guides' own look, and the default.
 */

export interface Scheme {
  key: string;
  label: string;
  /** What the picker says about it. */
  about: string;
}

export const SCHEMES: Scheme[] = [
  { key: "terracotta", label: "Terracotta", about: "Warm paper and a terracotta accent, as the guides" },
  { key: "graphite", label: "Graphite", about: "Cool greys and a signal orange" },
  { key: "teal", label: "Deep teal", about: "Calm and technical; warm colours only for problems" },
  { key: "indigo", label: "Indigo night", about: "Violet-tinted greys and an indigo accent" },
  { key: "mono", label: "Mono", about: "Greys only; colour means bad, warning or OK" },
  { key: "moss", label: "Moss", about: "Stone paper and a moss-green accent" },
  { key: "nordic", label: "Nordic steel", about: "Cool paper and a muted steel blue" },
];

export const DEFAULT_SCHEME = "terracotta";

/** A kept scheme read back: anything that isn't one is the default. */
export function schemeFrom(text: string | null): string {
  return SCHEMES.find((scheme) => scheme.key === text)?.key ?? DEFAULT_SCHEME;
}
