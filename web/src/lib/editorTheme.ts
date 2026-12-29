/**
 * The code editor's colour themes, the ones people know from their own editors, and what they set: the page's colour
 * variables on the editor's element alone, so its bars, tree, tabs, chat and code all take them and the page around it
 * doesn't change. The first is VS Code's own light or dark theme, whichever the page is. "Match the page" sets nothing. What's worked out from other colours (--bad-soft, --warn-soft, ...) is
 * said again for a themed element in styles/base.css, since a variable made of others keeps the page's.
 */

export type ThemeKind = "light" | "dark";

/** A theme's colours: the editor's own parts, then its code. */
export interface ThemeColours {
  /** Behind the code. */
  ground: string;
  /** Behind the side, the tabs and the bars. */
  side: string;
  hover: string;
  line: string;
  edge: string;
  text: string;
  quiet: string;
  accent: string;
  bad: string;
  warn: string;
  ok: string;
  /** Text selected or found. */
  found: string;
  keyword: string;
  /** True, None and other constants. */
  constant: string;
  function: string;
  string: string;
  number: string;
  comment: string;
  type: string;
  property: string;
  variable: string;
  /** Decorators. */
  meta: string;
  operator: string;
}

export interface EditorTheme {
  key: string;
  label: string;
  /** null for the two that go by the page. */
  kind: ThemeKind | null;
  colours: ThemeColours | null;
}

/** VS Code's own theme, light or dark as the page is: the one an editor starts with. */
export const VS_CODE_KEY = "vscode";
export const PAGE_THEME_KEY = "site";
const LIGHT_KEY = "light-modern";
const DARK_KEY = "dark-modern";

export const EDITOR_THEMES: EditorTheme[] = [
  { key: VS_CODE_KEY, label: "VS Code", kind: null, colours: null },
  { key: PAGE_THEME_KEY, label: "Match the page", kind: null, colours: null },
  {
    key: "dark-modern",
    label: "Dark Modern",
    kind: "dark",
    colours: {
      ground: "#1f1f1f",
      side: "#181818",
      hover: "#2a2d2e",
      line: "#2b2b2b",
      edge: "#454545",
      text: "#cccccc",
      quiet: "#9d9d9d",
      accent: "#4daafc",
      bad: "#f88070",
      warn: "#cca700",
      ok: "#89d185",
      found: "#264f78",
      keyword: "#c586c0",
      constant: "#569cd6",
      function: "#dcdcaa",
      string: "#ce9178",
      number: "#b5cea8",
      comment: "#6a9955",
      type: "#4ec9b0",
      property: "#9cdcfe",
      variable: "#9cdcfe",
      meta: "#dcdcaa",
      operator: "#d4d4d4",
    },
  },
  {
    key: "light-modern",
    label: "Light Modern",
    kind: "light",
    colours: {
      ground: "#ffffff",
      side: "#f8f8f8",
      hover: "#ececec",
      line: "#e5e5e5",
      edge: "#cecece",
      text: "#3b3b3b",
      quiet: "#616161",
      accent: "#005fb8",
      bad: "#c72e0f",
      warn: "#895503",
      ok: "#2b7a34",
      found: "#add6ff",
      keyword: "#af00db",
      constant: "#0000ff",
      function: "#795e26",
      string: "#a31515",
      number: "#098658",
      comment: "#008000",
      type: "#267f99",
      property: "#001080",
      variable: "#001080",
      meta: "#795e26",
      operator: "#3b3b3b",
    },
  },
  {
    key: "monokai",
    label: "Monokai",
    kind: "dark",
    colours: {
      ground: "#272822",
      side: "#1e1f1c",
      hover: "#3e3d32",
      line: "#3b3a32",
      edge: "#57584f",
      text: "#f8f8f2",
      quiet: "#a6a699",
      accent: "#a6e22e",
      bad: "#ff6188",
      warn: "#e6db74",
      ok: "#a6e22e",
      found: "#575b4d",
      keyword: "#f92672",
      constant: "#ae81ff",
      function: "#a6e22e",
      string: "#e6db74",
      number: "#ae81ff",
      comment: "#88846f",
      type: "#66d9ef",
      property: "#f8f8f2",
      variable: "#f8f8f2",
      meta: "#fd971f",
      operator: "#f92672",
    },
  },
  {
    key: "dracula",
    label: "Dracula",
    kind: "dark",
    colours: {
      ground: "#282a36",
      side: "#21222c",
      hover: "#343746",
      line: "#343746",
      edge: "#4f5269",
      text: "#f8f8f2",
      quiet: "#a9b2d6",
      accent: "#bd93f9",
      bad: "#ff7a7a",
      warn: "#ffb86c",
      ok: "#50fa7b",
      found: "#4b4f69",
      keyword: "#ff79c6",
      constant: "#bd93f9",
      function: "#50fa7b",
      string: "#f1fa8c",
      number: "#bd93f9",
      comment: "#7a88bd",
      type: "#8be9fd",
      property: "#f8f8f2",
      variable: "#f8f8f2",
      meta: "#ffb86c",
      operator: "#ff79c6",
    },
  },
  {
    key: "one-dark",
    label: "One Dark",
    kind: "dark",
    colours: {
      ground: "#282c34",
      side: "#21252b",
      hover: "#2f343d",
      line: "#333842",
      edge: "#4b5263",
      text: "#c5cbd6",
      quiet: "#969eae",
      accent: "#61afef",
      bad: "#ef7a84",
      warn: "#e5c07b",
      ok: "#98c379",
      found: "#3e4d63",
      keyword: "#c678dd",
      constant: "#d19a66",
      function: "#61afef",
      string: "#98c379",
      number: "#d19a66",
      comment: "#7f8899",
      type: "#e5c07b",
      property: "#e06c75",
      variable: "#d7dae0",
      meta: "#61afef",
      operator: "#56b6c2",
    },
  },
  {
    key: "github-dark",
    label: "GitHub Dark",
    kind: "dark",
    colours: {
      ground: "#0d1117",
      side: "#010409",
      hover: "#1c2128",
      line: "#30363d",
      edge: "#484f58",
      text: "#e6edf3",
      quiet: "#8d96a0",
      accent: "#58a6ff",
      bad: "#ff7b72",
      warn: "#d29922",
      ok: "#3fb950",
      found: "#1f4a7a",
      keyword: "#ff7b72",
      constant: "#79c0ff",
      function: "#d2a8ff",
      string: "#a5d6ff",
      number: "#79c0ff",
      comment: "#8b949e",
      type: "#ffa657",
      property: "#79c0ff",
      variable: "#e6edf3",
      meta: "#d2a8ff",
      operator: "#ff7b72",
    },
  },
  {
    key: "github-light",
    label: "GitHub Light",
    kind: "light",
    colours: {
      ground: "#ffffff",
      side: "#f6f8fa",
      hover: "#eaeef2",
      line: "#d8dee4",
      edge: "#c5ccd3",
      text: "#1f2328",
      quiet: "#59636e",
      accent: "#0969da",
      bad: "#cf222e",
      warn: "#8a5a00",
      ok: "#1a7f37",
      found: "#bcdcff",
      keyword: "#cf222e",
      constant: "#0550ae",
      function: "#8250df",
      string: "#0a3069",
      number: "#0550ae",
      comment: "#6e7781",
      type: "#953800",
      property: "#0550ae",
      variable: "#1f2328",
      meta: "#8250df",
      operator: "#cf222e",
    },
  },
  {
    key: "solarized-dark",
    label: "Solarized Dark",
    kind: "dark",
    colours: {
      ground: "#002b36",
      side: "#00212b",
      hover: "#073642",
      line: "#0d3f4c",
      edge: "#2f5a66",
      text: "#a9b8b8",
      quiet: "#8a9ca0",
      accent: "#4aa8e8",
      bad: "#f0716e",
      warn: "#c99a10",
      ok: "#9aad1c",
      found: "#17505f",
      keyword: "#93a800",
      constant: "#d56bb0",
      function: "#4a9fdf",
      string: "#2aa198",
      number: "#d56bb0",
      comment: "#6d868e",
      type: "#c99a10",
      property: "#93a1a1",
      variable: "#a9b8b8",
      meta: "#e0703f",
      operator: "#93a800",
    },
  },
  {
    key: "solarized-light",
    label: "Solarized Light",
    kind: "light",
    colours: {
      ground: "#fdf6e3",
      side: "#eee8d5",
      hover: "#e4ddc8",
      line: "#ded6c0",
      edge: "#c9c1aa",
      text: "#46585f",
      quiet: "#586a70",
      accent: "#166397",
      bad: "#c02624",
      warn: "#7a5900",
      ok: "#5f6f00",
      found: "#ddd2a8",
      keyword: "#6b7b00",
      constant: "#c02c75",
      function: "#1f78b8",
      string: "#1f7f78",
      number: "#c02c75",
      comment: "#7d8c8c",
      type: "#97710a",
      property: "#586e75",
      variable: "#46585f",
      meta: "#c04a16",
      operator: "#6b7b00",
    },
  },
  {
    key: "nord",
    label: "Nord",
    kind: "dark",
    colours: {
      ground: "#2e3440",
      side: "#292e39",
      hover: "#3b4252",
      line: "#3b4252",
      edge: "#56617a",
      text: "#d8dee9",
      quiet: "#a3adc0",
      accent: "#88c0d0",
      bad: "#e48a92",
      warn: "#ebcb8b",
      ok: "#a3be8c",
      found: "#4a5670",
      keyword: "#81a1c1",
      constant: "#81a1c1",
      function: "#88c0d0",
      string: "#a3be8c",
      number: "#b48ead",
      comment: "#7f8ba3",
      type: "#8fbcbb",
      property: "#d8dee9",
      variable: "#d8dee9",
      meta: "#d08770",
      operator: "#81a1c1",
    },
  },
  {
    key: "night-owl",
    label: "Night Owl",
    kind: "dark",
    colours: {
      ground: "#011627",
      side: "#010e1a",
      hover: "#0b2942",
      line: "#122d42",
      edge: "#2f4a63",
      text: "#d6deeb",
      quiet: "#8ba3b8",
      accent: "#82aaff",
      bad: "#ff7a78",
      warn: "#ecc48d",
      ok: "#8fdc8a",
      found: "#1d3b53",
      keyword: "#c792ea",
      constant: "#ff5874",
      function: "#82aaff",
      string: "#ecc48d",
      number: "#f78c6c",
      comment: "#718c8c",
      type: "#ffcb8b",
      property: "#7fdbca",
      variable: "#d6deeb",
      meta: "#c5e478",
      operator: "#7fdbca",
    },
  },
  {
    key: "tokyo-night",
    label: "Tokyo Night",
    kind: "dark",
    colours: {
      ground: "#1a1b26",
      side: "#16161e",
      hover: "#24283b",
      line: "#24283b",
      edge: "#414868",
      text: "#c0caf5",
      quiet: "#8b93b8",
      accent: "#7aa2f7",
      bad: "#f7768e",
      warn: "#e0af68",
      ok: "#9ece6a",
      found: "#2e3c64",
      keyword: "#bb9af7",
      constant: "#ff9e64",
      function: "#7aa2f7",
      string: "#9ece6a",
      number: "#ff9e64",
      comment: "#6b75a3",
      type: "#2ac3de",
      property: "#73daca",
      variable: "#c0caf5",
      meta: "#e0af68",
      operator: "#89ddff",
    },
  },
  {
    key: "catppuccin",
    label: "Catppuccin Mocha",
    kind: "dark",
    colours: {
      ground: "#1e1e2e",
      side: "#181825",
      hover: "#313244",
      line: "#313244",
      edge: "#585b70",
      text: "#cdd6f4",
      quiet: "#a6adc8",
      accent: "#cba6f7",
      bad: "#f38ba8",
      warn: "#f9e2af",
      ok: "#a6e3a1",
      found: "#45475a",
      keyword: "#cba6f7",
      constant: "#fab387",
      function: "#89b4fa",
      string: "#a6e3a1",
      number: "#fab387",
      comment: "#7f849c",
      type: "#f9e2af",
      property: "#89dceb",
      variable: "#cdd6f4",
      meta: "#f5c2e7",
      operator: "#94e2d5",
    },
  },
];

const FIRST_THEME = EDITOR_THEMES[0] as EditorTheme;

/** The theme a key names, VS Code's for one it doesn't know. */
export function editorTheme(key: string): EditorTheme {
  return EDITOR_THEMES.find((theme) => theme.key === key) ?? FIRST_THEME;
}

/** The theme a key is drawn in on a page that's `page`: VS Code's is its light or its dark one. */
export function drawnTheme(key: string, page: ThemeKind): EditorTheme {
  const theme = editorTheme(key);
  if (theme.key !== VS_CODE_KEY) return theme;
  return editorTheme(page === "dark" ? DARK_KEY : LIGHT_KEY);
}

/** The page's variables as a theme sets them on the editor's element; none for the page's own. */
export function themeVariables({ colours, kind }: EditorTheme): Record<string, string> {
  if (!colours || !kind) return {};
  return {
    "color-scheme": kind,
    "--ink": colours.text,
    "--muted": colours.quiet,
    "--accent": colours.accent,
    "--accent-deep": `color-mix(in srgb, ${colours.accent} 70%, ${colours.text})`,
    "--accent-soft": `color-mix(in srgb, ${colours.accent} 18%, ${colours.ground})`,
    "--page": colours.ground,
    "--surface": colours.ground,
    "--paper": colours.side,
    "--paper-2": colours.hover,
    "--line": colours.line,
    "--line-2": colours.edge,
    "--bad": colours.bad,
    "--bad-soft": `color-mix(in srgb, ${colours.bad} 15%, ${colours.ground})`,
    "--warn": colours.warn,
    "--ok": colours.ok,
    "--focus": colours.accent,
    "--code-found": colours.found,
    "--code-keyword": colours.keyword,
    "--code-constant": colours.constant,
    "--code-function": colours.function,
    "--code-string": colours.string,
    "--code-number": colours.number,
    "--code-comment": colours.comment,
    "--code-type": colours.type,
    "--code-property": colours.property,
    "--code-variable": colours.variable,
    "--code-meta": colours.meta,
    "--code-operator": colours.operator,
  };
}
