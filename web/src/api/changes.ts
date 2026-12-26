/**
 * What a Lambda function's Changes tab reads (server/lambda_changes.py): GET /api/lambda_functions/functions/<name>/
 * changes?old=&new=, what differs between two of its versions. Times are ISO UTC.
 */

import type { PageFinding } from "./errors";

/** One side of the comparison: '3' or '$LATEST', how a sentence names it, and when it last changed. */
export interface ComparedVersion {
  ref: string;
  label: string;
  changed: string | null;
}

/** One of its own files that differs, with its unified diff ('' lines when it's compared by size: see `note`). */
export interface FileChange {
  path: string;
  /** 'added', 'removed' or 'changed'. */
  status: string;
  old_size: number;
  new_size: number;
  added: number;
  removed: number;
  lines: string[];
  /** The Python functions and classes its changes are in. */
  definitions: string[];
  truncated: boolean;
  note: string | null;
}

/** A library packed with the code: null on the side it isn't on. */
export interface LibraryChange {
  name: string;
  old: string | null;
  new: string | null;
}

/** A setting that differs; an environment variable by name only. */
export interface SettingRow {
  setting: string;
  old: string;
  new: string;
  is_env: boolean;
  tone: string;
}

/** An AWS call the new code makes that the old didn't. */
export interface NewCall {
  label: string;
  permission: string;
  file: string;
  line: number;
}

/** A version there is to compare; same_code is null when it isn't known. */
export interface VersionStop {
  ref: string;
  description: string;
  changed: string | null;
  same_code: boolean | null;
}

export interface ChangesPage {
  function: string;
  old: ComparedVersion | null;
  new: ComparedVersion;
  verdict: { headline: string; detail: string; tone: string };
  files: FileChange[];
  /** The changed file worth reading first, '' when none stands out. */
  first_file: string;
  unchanged_files: number;
  is_code_compared: boolean;
  added: number;
  removed: number;
  libraries: LibraryChange[];
  settings: SettingRow[];
  calls: NewCall[];
  findings: PageFinding[];
  passing: string[];
  /** Newest first. */
  versions: VersionStop[];
}
