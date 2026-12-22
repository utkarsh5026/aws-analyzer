/**
 * Files on their way into the S3 browser, before they're sent: what was dropped on the page, pasted or picked, the
 * lines copied with Ctrl+C, and the panel that shows them. A drop anywhere on the page counts, so a file that misses
 * the list doesn't open in the browser in the page's place.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import type { BrowsedEntry } from "../../../api/types";
import { type Batch, batchesOf, filesFromDrop, filesFromPaste, type LocalFile } from "./incoming";

export type Arriving =
  | { kind: "upload"; batches: Batch[]; text: string }
  | { kind: "copy"; picks: BrowsedEntry[]; text: string };

/** What a dragged row carries: its address isn't enough, since ticked rows go together. */
export const ROWS_DRAGGED = "application/x-aws-analyzer-s3";

export interface Arrivals {
  arriving: Arriving | null;
  isReading: boolean;
  problem: string;
  /** Files are being dragged over the page. */
  isOver: boolean;
  /** The lines copied with Ctrl+C, waiting to be pasted. */
  clip: BrowsedEntry[];
  setClip: (picks: BrowsedEntry[]) => void;
  openUpload: () => void;
  openCopy: (picks: BrowsedEntry[], destination: string) => void;
  add: (files: LocalFile[] | Promise<LocalFile[]>, destination: string) => void;
  setBatches: (batches: Batch[]) => void;
  setText: (text: string) => void;
  close: () => void;
}

function isTyping(event: Event): boolean {
  const target = event.target;
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) &&
    !isTick(target)
  );
}

function isTick(target: HTMLElement): boolean {
  return target instanceof HTMLInputElement && target.type === "checkbox";
}

export function hasFiles(event: DragEvent): boolean {
  return Boolean(event.dataTransfer?.types.includes("Files"));
}

/** The folder row under a drag, as its s3:// address, or ''. */
function folderUnder(event: Event): string {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-folder]") : null;
  return target?.dataset.folder ?? "";
}

interface Watched {
  uri: string;
  checked: BrowsedEntry[];
  onShow: () => void;
}

export function useArrivals({ uri, checked, onShow }: Watched): Arrivals {
  const [arriving, setArriving] = useState<Arriving | null>(null);
  const [isReading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [isOver, setOver] = useState(false);
  const [clip, setClip] = useState<BrowsedEntry[]>([]);
  const reading = useRef(0);

  const openUpload = () => {
    setProblem("");
    if (arriving?.kind !== "upload") setArriving({ kind: "upload", batches: [], text: uri || "s3://" });
    onShow();
  };
  const openCopy = (picks: BrowsedEntry[], destination: string) => {
    setProblem("");
    setArriving({ kind: "copy", picks, text: destination || "s3://" });
    onShow();
  };
  const add = (files: LocalFile[] | Promise<LocalFile[]>, destination: string) => {
    const mine = ++reading.current;
    setProblem("");
    setReading(true);
    setArriving((before) => {
      if (before?.kind !== "upload") return { kind: "upload", batches: [], text: destination || "s3://" };
      return before.batches.length ? before : { ...before, text: destination || before.text };
    });
    onShow();
    Promise.resolve(files)
      .then(batchesOf)
      .then((found) =>
        setArriving((before) =>
          before?.kind === "upload" ? { ...before, batches: [...before.batches, ...found] } : before,
        ),
      )
      .catch((error) => setProblem(error instanceof Error ? error.message : String(error)))
      .finally(() => mine === reading.current && setReading(false));
  };

  const now = useRef({ uri, checked, clip, add, openCopy });
  now.current = { uri, checked, clip, add, openCopy };

  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      clearTimeout(leaving);
      setOver(true);
      leaving = setTimeout(() => setOver(false), 200);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      setOver(false);
      now.current.add(filesFromDrop(event.dataTransfer), folderUnder(event) || now.current.uri);
    };
    const copy = (event: ClipboardEvent) => {
      const picks = now.current.checked;
      if (!picks.length || isTyping(event) || String(getSelection() ?? "")) return;
      event.preventDefault();
      event.clipboardData?.setData("text/plain", picks.map((pick) => pick.uri).join("\n"));
      setClip(picks);
    };
    const paste = (event: ClipboardEvent) => {
      if (isTyping(event)) return;
      const files = event.clipboardData?.files;
      if (files?.length) now.current.add(filesFromPaste(files, new Date()), now.current.uri);
      else if (now.current.clip.length) now.current.openCopy(now.current.clip, now.current.uri);
      else return;
      event.preventDefault();
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    document.addEventListener("copy", copy);
    document.addEventListener("paste", paste);
    return () => {
      clearTimeout(leaving);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      document.removeEventListener("copy", copy);
      document.removeEventListener("paste", paste);
    };
  }, []);

  return {
    arriving,
    isReading,
    problem,
    isOver,
    clip,
    setClip,
    openUpload,
    openCopy,
    add,
    setBatches: (batches) => setArriving((before) => (before?.kind === "upload" ? { ...before, batches } : before)),
    setText: (text) => setArriving((before) => (before ? { ...before, text } : before)),
    close: () => {
      reading.current += 1;
      setReading(false);
      setProblem("");
      setArriving(null);
    },
  };
}
