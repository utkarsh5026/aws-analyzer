/**
 * What the server sends for a Lambda function's Code tab (server/lambda_code.py): its package's files and one file's
 * text, the lines a search found, and where a Python name is defined and used.
 */

import type { PageFinding } from "./errors";

/** What a file in the package is: its own source, a library's, a secrets file (never read), or anything else. */
export type PackageFileKind = "own" | "library" | "secret" | "other";

export interface PageFile {
  path: string;
  size: number;
  kind: PackageFileKind;
}

export interface CodePage {
  function: { name: string; runtime: string | null; handler: string | null; layers: unknown[]; package_type: string };
  size: number;
  unzipped: number;
  layer_size: number;
  files: PageFile[];
  handler_file: string | null;
  file: string | null;
  source: string | null;
  truncated: boolean;
  source_limit: number;
  note: string | null;
  handler_missing: boolean;
  too_big: boolean;
  findings: PageFinding[];
  /** What the package is made of and the sentence that leads the tab; null for a container image. */
  layout: PackageLayout | null;
}

/** One part of a package: what it is, its bytes unzipped, its kind ('own', 'runtime', 'library', 'other', 'secret'). */
export interface PackagePart {
  label: string;
  size: number;
  kind: string;
  note: string;
}

/** The Code tab's head (lambda_functions/analysis/package_layout.py). */
export interface PackageLayout {
  verdict: { headline: string; detail: string; tone: string };
  parts: PackagePart[];
}

/** A line a search found, with the lines around it as [number, text], itself included. */
export interface CodeMatch {
  file: string;
  line: number;
  text: string;
  context: [number, string][];
  /** The match's last line, when it runs over several. */
  end_line: number;
  /** The function, method or class the line is in, '' outside them all. */
  within: string;
}

export interface SearchPage {
  pattern: string;
  regex: boolean;
  match_case: boolean;
  matches: CodeMatch[];
  total: number;
  files_matched: number;
  files_searched: number;
  skipped: string[];
  /** The closest words in the code, when nothing was found. */
  did_you_mean: string[];
  note: string | null;
}

export interface CodeSymbol {
  name: string;
  kind: string;
  file: string;
  line: number;
  end_line: number;
  signature: string;
  decorators: string[];
  doc: string;
}

export interface SymbolUse {
  file: string;
  line: number;
  text: string;
  kind: string;
  within: string;
}

export interface SymbolPage {
  name: string;
  definitions: CodeSymbol[];
  uses: SymbolUse[];
  total_uses: number;
  files_read: number;
  skipped: string[];
  /** The closest words in the code, when nothing was found. */
  did_you_mean: string[];
  note: string | null;
}

/** What a line is marked for: an AWS call it makes, or a finding about it ('warn' or 'info'). */
export type LineMarkKind = "aws" | "warn" | "info";

/** A line worth marking in the editor, with a few words for its gutter and the sentence shown under it. */
export interface LineMark {
  file: string;
  line: number;
  kind: LineMarkKind;
  label: string;
  detail: string;
}

/** The lines of a function's code worth marking, and why there are none when its code couldn't be followed. */
export interface MarksPage {
  marks: LineMark[];
  note: string | null;
}
