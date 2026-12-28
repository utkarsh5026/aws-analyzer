/**
 * S3 files from the server (GET /api/s3/object): a file's address for the browser to show or download (the token in
 * it, since an <img> or a download can't add a header), the first part of it as bytes or text (a gzip file undone by
 * the browser's own DecompressionStream), and a Parquet file as hyparquet reads it, a range at a time.
 */

import type { AsyncBuffer } from "hyparquet";
import { api, pageToken, streamAddress, tokenHeaders } from "./client";

const TAIL_FOR_SIZE = "bytes=-1";

export interface FirstPart {
  bytes: Uint8Array<ArrayBuffer>;
  /** The whole file's size. */
  size: number;
  /** Whether the file goes on past what was read. */
  isCut: boolean;
}

export interface FirstText {
  text: string;
  isCut: boolean;
  /** The whole file's size, compressed for a gzip one. */
  size: number;
}

/** The address the browser shows a file from, or downloads it from (`download`: saved under its name). */
export function objectAddress(uri: string, download = false): string {
  const query = new URLSearchParams({ uri });
  if (download) query.set("download", "1");
  return streamAddress(`api/s3/object?${query}`);
}

async function messageOf(response: Response): Promise<string> {
  try {
    const answer = (await response.json()) as { message?: string };
    return answer.message ?? `The server answered ${response.status}.`;
  } catch {
    return `The server answered ${response.status}.`;
  }
}

function sizeFrom(response: Response, read: number): number {
  const range = response.headers.get("Content-Range") ?? "";
  const total = Number(range.split("/")[1]);
  return Number.isFinite(total) && total > 0 ? total : read;
}

async function fetchRange(uri: string, range: string): Promise<Response> {
  const response = await fetch(`api/s3/object?${new URLSearchParams({ uri })}`, {
    headers: { ...tokenHeaders(), Range: range },
  });
  if (response.status === 416) return response;
  if (!response.ok) throw new Error(await messageOf(response));
  return response;
}

/** The first `most` bytes of a file, with its size. */
export async function firstPart(uri: string, most: number): Promise<FirstPart> {
  const response = await fetchRange(uri, `bytes=0-${most - 1}`);
  if (response.status === 416) return { bytes: new Uint8Array(), size: 0, isCut: false };
  const bytes = new Uint8Array(await response.arrayBuffer());
  const size = sizeFrom(response, bytes.length);
  return { bytes, size, isCut: bytes.length < size };
}

function joined(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

async function gunzipped(bytes: Uint8Array<ArrayBuffer>, most: number): Promise<Omit<FirstText, "size">> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts: Uint8Array[] = [];
  let read = 0;
  let isCut = false;
  try {
    while (read < most) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      read += value.length;
    }
    isCut = read >= most;
  } catch {
    isCut = true;
  } finally {
    reader.cancel().catch(() => undefined);
  }
  return { text: new TextDecoder().decode(joined(parts).slice(0, most)), isCut };
}

/**
 * The start of a file as text, about `most` bytes of it; a gzip file is read compressed and undone here, as far as
 * the bytes read go.
 */
export async function firstText(uri: string, most: number, gzipped: boolean): Promise<FirstText> {
  const part = await firstPart(uri, most);
  if (gzipped) {
    const text = await gunzipped(part.bytes, most);
    return { text: text.text, isCut: text.isCut || part.isCut, size: part.size };
  }
  return { text: new TextDecoder().decode(part.bytes), isCut: part.isCut, size: part.size };
}

/** A file's size, from one byte of it, when the listing didn't say. */
export async function sizeOf(uri: string): Promise<number> {
  const response = await fetchRange(uri, TAIL_FOR_SIZE);
  await response.arrayBuffer();
  return sizeFrom(response, 0);
}

/** A file as hyparquet reads it: each slice it asks for is one ranged request. */
export function rangedFile(uri: string, size: number): AsyncBuffer {
  return {
    byteLength: size,
    async slice(start: number, end?: number) {
      const last = (end ?? size) - 1;
      const response = await fetchRange(uri, `bytes=${start}-${last}`);
      return response.arrayBuffer();
    },
  };
}

/** What a .zip of some picks would hold (POST /api/s3/zip-plan). */
export interface ZipPlan {
  files: number;
  bytes: number;
  name: string;
}

/** The plan of a .zip of the picks, or an Error with the server's words (too many, too big, nothing in them). */
export function zipPlan(uris: string[], name = ""): Promise<ZipPlan> {
  return api<ZipPlan>("api/s3/zip-plan", { uris, name });
}

function hiddenField(form: HTMLFormElement, name: string, value: string) {
  const field = document.createElement("input");
  field.type = "hidden";
  field.name = name;
  field.value = value;
  form.append(field);
}

/**
 * Downloads the picks as one .zip: a form posted to POST /api/s3/zip, so the browser saves the answer as it comes
 * (a .zip can be gigabytes; the page never holds it). The token goes in the form, since a download can't add a header.
 */
export function downloadZip(uris: string[], name: string) {
  const form = document.createElement("form");
  form.method = "post";
  form.action = "api/s3/zip";
  form.hidden = true;
  hiddenField(form, "token", pageToken());
  hiddenField(form, "name", name);
  for (const uri of uris) hiddenField(form, "uri", uri);
  document.body.append(form);
  form.submit();
  form.remove();
}
