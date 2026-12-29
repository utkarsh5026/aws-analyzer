import { describe, expect, it } from "vitest";
import {
  drawnTheme,
  EDITOR_THEMES,
  editorTheme,
  PAGE_THEME_KEY,
  type ThemeColours,
  themeVariables,
  VS_CODE_KEY,
} from "./editorTheme";

const TEXT_CONTRAST = 4.5;
const COMMENT_CONTRAST = 3;

function brightness(hex: string): number {
  const parts = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const [red = 0, green = 0, blue = 0] = parts.map((part) =>
    part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [low = 0, high = 0] = [brightness(one), brightness(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

const themed = EDITOR_THEMES.flatMap(({ label, colours }) => (colours ? [{ label, colours }] : []));

describe("editor themes", () => {
  it("have a key each, VS Code's first", () => {
    expect(new Set(EDITOR_THEMES.map((theme) => theme.key)).size).toBe(EDITOR_THEMES.length);
    expect(EDITOR_THEMES[0]?.key).toBe(VS_CODE_KEY);
  });

  it("are VS Code's for a key they don't know, light or dark as the page is", () => {
    expect(editorTheme("vim").key).toBe(VS_CODE_KEY);
    expect(drawnTheme("vim", "light").key).toBe("light-modern");
    expect(drawnTheme(VS_CODE_KEY, "dark").key).toBe("dark-modern");
    expect(drawnTheme("dracula", "light").key).toBe("dracula");
  });

  it("set nothing to match the page", () => {
    expect(themeVariables(drawnTheme(PAGE_THEME_KEY, "dark"))).toEqual({});
    expect(themeVariables(editorTheme("dracula"))["--surface"]).toBe("#282a36");
  });

  it.each(themed)("$label's words can be read on its grounds", ({ colours }) => {
    const words: (keyof ThemeColours)[] = ["text", "quiet", "accent", "bad", "warn", "ok"];
    const faint = words.flatMap((word) =>
      (["ground", "side"] as const)
        .filter((ground) => contrast(colours[word], colours[ground]) < TEXT_CONTRAST)
        .map((ground) => `${word} on ${ground}`),
    );
    expect(faint).toEqual([]);
    expect(contrast(colours.quiet, colours.hover)).toBeGreaterThanOrEqual(COMMENT_CONTRAST);
  });

  it.each(themed)("$label's code can be read", ({ colours }) => {
    const code: (keyof ThemeColours)[] = ["keyword", "constant", "function", "string", "number", "comment"];
    code.push("type", "property", "variable", "meta", "operator");
    const faint = code.filter((part) => contrast(colours[part], colours.ground) < COMMENT_CONTRAST);
    expect(faint).toEqual([]);
  });
});
