/**
 * A Word file (.docx) laid out as pages in the page, the way the browser shows a PDF: the whole file read (up to
 * WORD_MOST_BYTES), then docx-preview (loaded when the first one opens) draws its pages, headers, footers, tables,
 * pictures and footnotes into a box of their own, scaled down to the box's width (never up) as a PDF viewer fits a
 * page, and again when the box changes size (Full screen). The file is someone else's text, so its pictures come as data:
 * URLs (the page's Content-Security-Policy refuses blob: ones), its embedded fonts are left out, and a link keeps only
 * an http(s), mailto or #bookmark address, opening in a new tab.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { firstPart } from "../../api/s3files";
import type { BrowsedEntry } from "../../api/types";
import { safeLink, wordWords } from "../../lib/preview";
import { humanSize } from "../../lib/progress";
import { S3_READING, SPIN, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";

const PV_WORD = [
  "aa-pv-word tw:[.aa-pv-full_&]:max-h-[calc(100vh_-_90px)] tw:max-h-[var(--aa-pv-tall,70vh)] tw:overflow-auto tw:border",
  "tw:border-line tw:rounded-[9px] tw:bg-paper-2 tw:[&_.aa-docx-wrapper]:[background:transparent]",
  "tw:[&_.aa-docx-wrapper]:pt-5 tw:[&_.aa-docx-wrapper]:px-4 tw:[&_.aa-docx-wrapper]:pb-0",
  "tw:[&_.aa-docx-wrapper]:items-center tw:[&_.aa-docx-wrapper_>_section.aa-docx]:[flex:0_0_auto]",
  "tw:[&_.aa-docx-wrapper_>_section.aa-docx]:[color:#1f1f1f]",
  "tw:[&_.aa-docx-wrapper_>_section.aa-docx]:[box-shadow:0_1px_3px_rgba(43,38,34,.18)]",
  "tw:[&_.aa-docx-wrapper_>_section.aa-docx]:mb-5",
].join(" ");

const WORD_MOST_BYTES = 40 * 1024 * 1024;
const PAGE_CLASS = "aa-docx";
const PAGE_GAP = 32;

type Drawing = { state: "reading" } | { state: "drawn"; said: string } | { state: "failed"; message: string };

async function wholeFile(entry: BrowsedEntry): Promise<Uint8Array<ArrayBuffer>> {
  const part = await firstPart(entry.uri, WORD_MOST_BYTES);
  if (part.isCut) {
    throw new Error(
      `It's ${humanSize(part.size)}, more than the ${humanSize(WORD_MOST_BYTES)} a preview reads: download it to open it.`,
    );
  }
  return part.bytes;
}

function tameLinks(box: HTMLElement) {
  for (const link of box.querySelectorAll("a")) {
    const href = safeLink(link.getAttribute("href") ?? "");
    if (!href) {
      link.removeAttribute("href");
      continue;
    }
    link.setAttribute("href", href);
    if (href.startsWith("#")) continue;
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
  }
}

async function drawWord(entry: BrowsedEntry, box: HTMLElement): Promise<string> {
  const [{ renderAsync }, bytes] = await Promise.all([import("docx-preview"), wholeFile(entry)]);
  box.replaceChildren();
  await renderAsync(bytes, box, box, {
    className: PAGE_CLASS,
    useBase64URL: true,
    ignoreFonts: true,
    breakPages: true,
    renderComments: false,
    renderChanges: false,
  });
  tameLinks(box);
  const pages = box.querySelectorAll(`section.${PAGE_CLASS}`).length;
  return wordWords(Math.max(pages, 1), humanSize(bytes.length));
}

/**
 * Scales the pages to the box's width: CSS zoom on the wrapper, so the scroll height shrinks with them. The page's
 * own width is read once, unzoomed, and kept on the wrapper.
 */
function fitPages(box: HTMLElement) {
  const wrapper = box.querySelector<HTMLElement>(`.${PAGE_CLASS}-wrapper`);
  const page = wrapper?.querySelector<HTMLElement>(`section.${PAGE_CLASS}`);
  if (!wrapper || !page) return;
  if (!wrapper.dataset.pageWidth && page.offsetWidth > 0) wrapper.dataset.pageWidth = String(page.offsetWidth);
  const pageWidth = Number(wrapper.dataset.pageWidth);
  const room = box.clientWidth - PAGE_GAP;
  if (!pageWidth || room <= 0) return;
  wrapper.style.zoom = String(Math.min(1, room / pageWidth));
}

/** The Word file's pages, drawn into their box; `said` gets what was read once they're drawn (`again` draws afresh). */
export function WordPages({
  entry,
  again,
  said,
}: {
  entry: BrowsedEntry;
  again: number;
  said: (words: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<Drawing>({ state: "reading" });

  useEffect(() => {
    const target = box.current;
    if (!target) return;
    let isCurrent = true;
    setDrawing({ state: "reading" });
    said("");
    drawWord(entry, target)
      .then((words) => {
        if (!isCurrent) return;
        setDrawing({ state: "drawn", said: words });
        said(words);
        requestAnimationFrame(() => fitPages(target));
      })
      .catch((error) => {
        if (!isCurrent) return;
        target.replaceChildren();
        setDrawing({ state: "failed", message: String(error?.message ?? error) });
      });
    return () => {
      isCurrent = false;
    };
  }, [entry.uri, again]);

  useEffect(() => {
    const target = box.current;
    if (!target) return;
    const watcher = new ResizeObserver(() => fitPages(target));
    watcher.observe(target);
    return () => watcher.disconnect();
  }, []);

  return (
    <>
      {drawing.state === "reading" ? (
        <p class={S3_READING} role="status">
          <span class={SPIN} aria-hidden="true" />
          {`Laying out ${entry.name}…`}
        </p>
      ) : null}
      {drawing.state === "failed" ? (
        <SmallTrouble class={STATUS}>{`Couldn't lay out ${entry.name} here: ${drawing.message}`}</SmallTrouble>
      ) : null}
      <div ref={box} class={drawing.state === "drawn" ? PV_WORD : `${PV_WORD} aa-pv-word-off tw:hidden`} />
    </>
  );
}
