/**
 * The file or folder a pasted S3 address points at, for the search boxes: the server is asked which of the two it is
 * (GET /api/s3/open, at most two S3 requests) once the typing pauses, and opening it before the answer has come opens
 * it when it does.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../api/client";
import type { OpenedPath } from "../api/types";
import { browseRoute } from "../lib/folder";
import { s3Place } from "../lib/pasted";

const TYPING_PAUSE_MS = 250;

export interface S3Place {
  /** The path as an s3:// address, '' when what's typed isn't one inside a bucket. */
  uri: string;
  kind: "file" | "folder";
  /** What it is, that it's being looked up, or why it can't be opened. */
  about: string;
  /** Opens it in the S3 browser, once it's known what it is. */
  open: () => void;
}

interface Found {
  uri: string;
  opened: OpenedPath | null;
  error: string;
}

function aboutPlace(uri: string, found: Found | null): string {
  if (!found) return "Looking for it in S3…";
  if (!found.opened) return found.error;
  if (found.opened.notice) return found.opened.notice;
  return found.opened.file ? `File in ${found.opened.folder}` : `Folder in s3://${uri.slice(5).split("/")[0]}/`;
}

/** Where the text typed points inside a bucket; `onOpen` is handed its address in the S3 browser when it's opened. */
export function useS3Place(text: string, onOpen: (route: string) => void): S3Place {
  const uri = s3Place(text);
  const [answer, setAnswer] = useState<Found | null>(null);
  /** The path to open as soon as it's known what it is. */
  const waitingFor = useRef("");
  const found = answer?.uri === uri ? answer : null;

  useEffect(() => {
    if (!uri) return;
    let isCurrent = true;
    const look = async () => {
      let next: Found;
      try {
        const opened = await api<OpenedPath>(`api/s3/open?${new URLSearchParams({ path: uri })}`);
        next = { uri, opened, error: "" };
      } catch (error) {
        next = { uri, opened: null, error: error instanceof Error ? error.message : String(error) };
      }
      if (!isCurrent) return;
      setAnswer(next);
      if (waitingFor.current === uri && next.opened && !next.opened.notice) openPlace(next.opened);
    };
    const timer = setTimeout(look, TYPING_PAUSE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
      if (waitingFor.current === uri) waitingFor.current = "";
    };
  }, [uri]);

  const openPlace = (opened: OpenedPath) => onOpen(browseRoute({ uri: opened.folder, file: opened.file }));
  const open = () => {
    if (found?.opened) openPlace(found.opened);
    else if (!found) waitingFor.current = uri;
  };
  const isFile = found?.opened ? found.opened.file !== "" : !uri.endsWith("/");
  return { uri, kind: isFile ? "file" : "folder", about: aboutPlace(uri, found), open };
}
