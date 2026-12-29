/**
 * A file's icon by its language (lib/codeFiles.ts): the language's own mark, from react-icons (Simple Icons), and VS
 * Code's (codicons) for what has none, in the colours VS Code's file icons have. The code editor, the Code tab and the
 * question box's list of files draw it.
 */

import { signal } from "@preact/signals";
import type { IconType } from "react-icons";
import { type FileMark, type FileTone, fileLook } from "../../lib/codeFiles";

const drawings = signal<Record<FileMark, IconType> | null>(null);
let isAsked = false;

/** The drawings, loaded the first time a file is drawn; until then an icon is its empty box, so nothing moves. */
function useDrawings(): Record<FileMark, IconType> | null {
  if (!isAsked) {
    isAsked = true;
    import("./languageDrawings").then((loaded) => {
      drawings.value = loaded.DRAWING;
    });
  }
  return drawings.value;
}

const TONES: Record<FileTone, string> = {
  blue: "tw:[color:var(--fi-blue)]",
  yellow: "tw:[color:var(--fi-yellow)]",
  red: "tw:[color:var(--fi-red)]",
  purple: "tw:[color:var(--fi-purple)]",
  green: "tw:[color:var(--fi-green)]",
  orange: "tw:[color:var(--fi-orange)]",
  pink: "tw:[color:var(--fi-pink)]",
  grey: "tw:[color:var(--fi-grey)]",
};
const BOX = "aa-fi tw:grid tw:flex-none tw:place-items-center tw:w-4 tw:h-4";
/** Simple Icons fill their box, where VS Code's own leave a margin. */
const BRAND_SIZE = 13;
const CODICON_SIZE = 16;
const CODICONS = new Set<FileMark>([
  "json",
  "database",
  "table",
  "settings",
  "text",
  "image",
  "pdf",
  "archive",
  "binary",
  "lock",
  "file",
]);

export function LanguageIcon({ path }: { path: string }) {
  const { mark, tone, label } = fileLook(path);
  const Drawing = useDrawings()?.[mark];
  return (
    <span class={`${BOX} aa-fi-${mark} ${TONES[tone]}`} title={label}>
      {Drawing ? <Drawing size={CODICONS.has(mark) ? CODICON_SIZE : BRAND_SIZE} aria-hidden="true" /> : null}
    </span>
  );
}
