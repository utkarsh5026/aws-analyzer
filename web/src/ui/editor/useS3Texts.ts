/**
 * The text of the S3 files open in the code editor, read once each by the browser (GET /api/s3/object, its first
 * TEXT_MOST bytes) and kept until the file is opened anew.
 */

import { useEffect, useState } from "preact/hooks";
import { firstText } from "../../api/s3files";
import { asS3Text, openingUri, type S3Text } from "../../lib/editorThings";
import { isGzipped } from "../../lib/preview";
import { openInCodeEditor } from "../../state";

/** How much of a file is read: past this it's better looked at in S3's browser, or with a query. */
const TEXT_MOST = 1024 * 1024;

export interface S3Read {
  text: S3Text | null;
  error: string;
}

const kept = new Map<string, S3Read>();
const underway = new Map<string, Promise<void>>();
const NOT_READ: S3Read = { text: null, error: "" };

/** What's been read of a file; nothing when it hasn't been. */
export function s3Read(uri: string): S3Read {
  return kept.get(uri) ?? NOT_READ;
}

/** Has a file read again the next time it's shown. */
export function forgetS3Text(uri: string): void {
  kept.delete(uri);
}

/** Opens an S3 file in the code editor, beside what it has, as it is in the bucket now. */
export function openS3InEditor(uri: string): void {
  forgetS3Text(uri);
  openInCodeEditor(openingUri(uri));
}

async function readText(uri: string): Promise<void> {
  try {
    const { text, size, isCut } = await firstText(uri, TEXT_MOST, isGzipped(uri));
    kept.set(uri, { text: asS3Text(text, size, isCut), error: "" });
  } catch (problem) {
    kept.set(uri, { text: null, error: problem instanceof Error ? problem.message : String(problem) });
  } finally {
    underway.delete(uri);
  }
}

function readOnce(uri: string): Promise<void> {
  const reading = underway.get(uri) ?? readText(uri);
  underway.set(uri, reading);
  return reading;
}

/** Reads the files not read yet, side by side, and draws again as each comes. */
export function useS3Texts(uris: string[]): (uri: string) => S3Read {
  const [, countRead] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    for (const uri of uris) {
      if (!kept.has(uri)) readOnce(uri).then(() => isCurrent && countRead((reads) => reads + 1));
    }
    return () => {
      isCurrent = false;
    };
  }, [uris.join("\n")]);
  return s3Read;
}
