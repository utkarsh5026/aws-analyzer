/**
 * What the server's API sends: the catalog of services and commands (GET /api/catalog), a report, a job and its
 * events (POST /api/jobs, GET /api/jobs/<id>/events), one service's resources for the search
 * (GET /api/resources/<service>), what needs attention in one (GET /api/attention/...), and the live streams'
 * samples (GET /api/live/...).
 */

import type { Part } from "../blocks/types";

/** One of a command's parameters as its form shows it (server/catalog.py's Parameter). */
export interface Parameter {
  name: string;
  /** The default written as Python, '' when there's none (then it's required). */
  default: string;
  required: boolean;
  /** 'flag' (a checkbox, for a True / False default) or 'text'. */
  kind: "flag" | "text";
  /** False after a bare * in the signature: it can only be given by name. */
  positional: boolean;
}

/** A command the page can run (server/catalog.py's Command). */
export interface Command {
  name: string;
  signature: string;
  about: string;
  doc: string;
  group: string;
  parameters: Parameter[];
  /** A few plain words for it ('Errors by cause'), its name when it has none (server/titles.py). */
  title: string;
  /** Whether the page runs it as soon as it's opened: a list that needs nothing typed (server/opening.py). */
  runs_on_open: boolean;
  /** The parameter the page's filter box stands in for on such a list ('match'), '' when none. */
  filter: string;
}

/** A service and the commands the page offers of its View. */
export interface Service {
  key: string;
  title: string;
  icon: string;
  /** Whether its reports come as data too (GET /api/data). */
  data: boolean;
  /** Whether the page can search its resources (GET /api/resources). */
  searchable: boolean;
  /** Whether its page checks what needs attention in it (GET /api/attention). */
  checkable: boolean;
  /** The command whose report is about all its resources (its attention check's), '' when none. */
  overview: string;
  /** The IAM permissions its pages read with, for the policy offered when AWS refuses one. */
  permissions: string[];
  commands: Command[];
}

export interface Catalog {
  version: string;
  /** The region it reads, '' when neither --region nor boto3 gives one: the page asks for it first. */
  region: string;
  profile: string;
  /** Whether the server was started with --allow-uploads. */
  uploads: boolean;
  /** Whether the account is made up (`aws-analyzer demo`). */
  demo: boolean;
  services: Service[];
}

/** An AWS profile on the server's machine: how it signs in, in words, and the region it names. */
export interface AwsProfile {
  name: string;
  signs_in_with: string;
  region: string;
  needs_code: boolean;
}

/** How the server stands with AWS (server/sign_in.py): signed in, or what's wrong and the commands that fix it. */
export interface SignIn {
  state: "ok" | "missing" | "expired" | "refused" | "unchecked";
  profile: string;
  account: string;
  who: string;
  headline: string;
  words: string;
  steps: string[];
  /** Whether the server has to be started again for the fix to count. */
  restart: boolean;
  error: string;
  profiles: AwsProfile[];
  region: string;
}

/** One block of a report as JSON (_kit/blockjson.py): its kind ('title', 'table', ..., 'html') and its parts. */
export interface Block {
  kind: string;
  [part: string]: unknown;
}

/** One report as blocks, the box class they go in, and the CSS rules its blocks added (_report_json). */
export interface ReportBlocks {
  box_class: string;
  badge: string;
  rules: string[];
  blocks: Block[];
}

/**
 * A command's report (server/runner.py's Report): the call it ran, its arguments as form texts, its HTML, and each
 * report it showed as blocks.
 */
export interface Report {
  service: string;
  command: string;
  call: string;
  arguments: Record<string, string>;
  html: string;
  seconds: number;
  reports: ReportBlocks[];
}

/** How far a job has got (a View's progress tick): what it's reading, how many so far, of how many. */
export interface Progress {
  label: string;
  /** What it counts ('objects', 'items read'), or 'B' for bytes. */
  unit: string;
  count: number;
  total: number | null;
  /** Seconds since this count started. */
  seconds: number;
}

export type JobState = "running" | "done" | "failed" | "stopped";

/** A job as the server lists it (server/jobs.py's Job.summary). */
export interface JobSummary {
  id: string;
  service: string;
  command: string;
  call: string;
  arguments: Record<string, string>;
  started_at: string;
  state: JobState;
  seconds: number;
  progress: Progress | null;
  events: number;
  stopping: boolean;
  /** Whether the server itself puts its end in the notification centre (server/notifications/errands.py). */
  is_errand: boolean;
}

/** A report a job showed: as the notebook draws it, and as blocks. */
export interface ReportEvent {
  html: string;
  report: ReportBlocks;
}

/** A sentence a job or a live stream says (stopping, a read that failed). */
export interface NoteEvent {
  text: string;
  level: string;
}

/** How a job ended. */
export interface DoneEvent {
  state: JobState;
  seconds: number;
}

/** One function in Lambda's live activity: CloudWatch's last minutes, a value a minute, oldest first. */
export interface ActivityRow {
  name: string;
  arn: string;
  region: string;
  runtime: string;
  timeout: number;
  calls: number[];
  errors: number[];
  concurrency: number[];
  total_calls: number;
  total_errors: number;
  minutes_since_called: number | null;
}

/** A sample of Lambda's live activity (server/feeds.py's lambda_functions/activity). */
export interface ActivitySample {
  read_at: string;
  minutes: number;
  functions: ActivityRow[];
  quiet: number;
  metrics_read: number;
  errors: Record<string, string>;
}

/** What a live stream says it is when it starts. */
export interface LiveStart {
  service: string;
  feed: string;
  params: Record<string, string>;
  every: number;
  minutes: number;
  about: string;
}

/** One thing a listing said about a resource ('Runtime' -> 'python3.12'). */
export interface Fact {
  label: string;
  value: string;
}

/** One thing the search finds (server/resources.py's Resource), with the command that opens its report. */
export interface Resource {
  kind: string;
  name: string;
  detail: string;
  command: string;
  arguments: Record<string, string>;
  /** What its listing call already said about it, for the quick look. */
  facts: Fact[];
}

/** One service's resources, as its listing call read them (server/resources.py's ResourceIndex). */
export interface ResourceIndex {
  service: string;
  resources: Resource[];
  /** When they were read, ISO 8601. */
  read_at: string;
  seconds: number;
  /** True when the server answered from what it kept rather than asking AWS. */
  from_memory: boolean;
}

/** How bad a concern is. */
export type Level = "bad" | "warn" | "info";

/** A resource a concern names, and the command that opens it ('' when there's none). */
export interface Target {
  name: string;
  command: string;
  arguments: Record<string, string>;
}

/** One thing that needs attention (server/attention.py's Concern). */
/** What a concern says about one of its resources alone (server/attention.py's ConcernCase). */
export interface ConcernCase {
  /** The resource, '' when the concern has a single case. */
  name: string;
  parts: Part[];
  /** The AWS CLI commands that fix it, whole. */
  commands: string[];
}

export interface Concern {
  level: Level;
  /** What's wrong, the sentence's lead. */
  headline: string;
  /** Why it matters and what to do. */
  detail: string;
  targets: Target[];
  /** The detail as parts: only what holds for every resource. */
  parts: Part[];
  /** What differs between the resources, and each one's commands. */
  cases: ConcernCase[];
}

/** What one check of a service found (server/attention.py's Attention). */
export interface Attention {
  service: string;
  /** The overview it ran, as written in a notebook ('functions()'). */
  call: string;
  command: string;
  verdict: string;
  tone: string;
  /** [label, value, tone] */
  cards: string[][];
  concerns: Concern[];
  /** Why the service couldn't be read, when it couldn't. */
  note: string;
  checked_at: string;
  seconds: number;
  from_memory: boolean;
  /** 'No Lambda functions', when the service has nothing in it; else ''. */
  nothing: string;
  /** Whether another region may hold some. */
  is_regional: boolean;
}

/** Where a traceback says the function's own code failed (server/runs.py's `failing`): its path in the package. */
export interface Failing {
  path: string;
  line: number;
}

/** A REPORT line's numbers (server/runs.py's `numbers`). */
export interface ReportNumbers {
  duration_ms: number | null;
  billed_ms: number | null;
  memory_mb: number | null;
  max_memory_mb: number | null;
  init_ms: number | null;
}

/** One line a Lambda run logged, as the Logs tab shows it (server/runs.py). */
export interface RunLine {
  time: string;
  /** The line without what Lambda writes before it; a REPORT line summed up. */
  text: string;
  /** It matched the search that found its run. */
  matched: boolean;
  /** It reports an error. */
  error: boolean;
  /** It's the REPORT line Lambda logs at the end of a run. */
  report: boolean;
  /** 'error', 'warn', 'info', 'debug', 'platform' (Lambda's START, END...), 'report' or '' when it doesn't say. */
  level: string;
  /** The line without what Lambda writes before it; a JSON line's message, an error with its traceback. */
  body: string;
  /** A JSON line's other fields, in its order. */
  fields: { key: string; value: string }[];
  /** A REPORT line's numbers. */
  numbers: ReportNumbers | null;
  /** Where its traceback says the function's own code failed. */
  failing: (Failing & { function: string }) | null;
}

/** What a run's status is: how it ended, or that it hasn't. */
export type RunStatus = "ok" | "failed" | "timeout" | "logged" | "running";

/** One run of a Lambda function (server/runs.py's run_json). */
export interface RunInfo {
  key: string;
  request_id: string;
  stream: string;
  version: string | null;
  status: RunStatus;
  start: string;
  end: string;
  cold: boolean;
  duration_ms: number | null;
  billed_ms: number | null;
  memory_mb: number | null;
  max_memory_mb: number | null;
  init_ms: number | null;
  error: { kind: string; summary: string } | null;
  lines: RunLine[];
  /** The fields the query, sort or grouping names, as words ({rows: '889'}), when they aren't the line's own. */
  values?: Record<string, string>;
}

/** What a search did as a query of the runs' fields (duration > 15s and cold), rather than words. */
export interface RunsQuery {
  text: string;
  /** How many runs it kept, of how many read. */
  kept: number;
  read: number;
  /** Why it couldn't be read ('' when it was): it wasn't applied. */
  problem: string;
  /** Fields it names that no run has, each with the one it most likely meant. */
  unknown: { field: string; meant: string | null }[];
}

/** A field the runs have: Lambda's, or one the function logs (path, query.region, event.*). */
export interface RunField {
  name: string;
  /** How many of the runs read have it. */
  runs: number;
  about: string;
  /** 'ms', 'mb', 'pct', 'bool', 'time' or '' for one read as it's written. */
  kind: string;
  /** The function logged it (a JSON line's key, or the event), rather than Lambda's own. */
  logged: boolean;
}

/** The runs that share one value of the field grouped by, summed up, with the keys of its runs. */
export interface RunGroup {
  value: string;
  runs: number;
  failed: number;
  cold: number;
  median_ms: number | null;
  slowest_ms: number | null;
  keys: string[];
}

/** A function's runs in a window (GET /api/lambda_functions/runs). */
export interface RunsPage {
  function: string;
  region: string;
  log_group: string;
  timeout_s: number;
  since: string;
  until: string;
  search: string;
  pattern: string | null;
  /** The read stopped at its limit before reaching `since`. */
  truncated: boolean;
  covered_from: string | null;
  /** The newest line in the log group, when the window had none. */
  latest: string | null;
  errors: Record<string, string>;
  runs: RunInfo[];
  /** The separate UTC days read ('2026-11-09'), when the tab asked for days rather than one stretch. */
  days?: string[];
  /** The search as a query of the runs' fields, null when it was words or empty. */
  query?: RunsQuery | null;
  fields?: RunField[];
  /** The fields each run's `values` holds. */
  shown?: string[];
  sort?: string;
  group_by?: string;
  groups?: RunGroup[];
  /** How many runs there are, when more than were sent. */
  matched?: number;
  /** What the read's limit left out, null when it read everything. */
  more?: ReadMore | null;
  /** How many days the log group keeps, when that's fewer than were asked for. */
  kept?: { days: number; asked_days: number } | null;
}

/** What a read of the runs left out because of its limit (server/run_limits.py). */
export interface ReadMore {
  /** The log lines it could go through. */
  limit: number;
  since: string;
  /** How far back it got; null when it's only some of the runs found that weren't read whole. */
  covered_from: string | null;
  /** How many places hold the words searched for, and how many of them were read whole. */
  found: number;
  read: number;
  /** About how many lines the whole window takes. */
  needs: number | null;
  /** The limit that would do, or the biggest there is; null when it's in use. */
  next: number | null;
  is_enough: boolean;
}

/** A run going now, as the live lines stream sees it: a START line without a REPORT line yet. */
export interface RunningNow {
  request_id: string;
  started: string;
  seconds: number;
}

/** A sample of one function's live log lines (server/feeds.py's lambda_functions/lines). */
export interface LinesSample {
  read_at: string;
  function: string;
  timeout: number;
  /** The runs holding a line read this time, whole, newest first: they replace the runs of the same key. */
  runs: RunInfo[];
  running: RunningNow[];
  cut: number;
  /** Runs with new lines that weren't sent, because there were too many at once. */
  runs_cut: number;
  /** Whether more lines came since the last read than a read takes. */
  skipped: boolean;
}

/** A check and the report it was read from (GET /api/attention/<service>). */
export interface Checked {
  attention: Attention;
  report: Report;
}

/** A bucket, folder or file as the S3 browser lists it (server/s3_browse.py's BrowsedEntry). */
export interface BrowsedEntry {
  kind: "bucket" | "folder" | "file";
  name: string;
  key: string;
  uri: string;
  size: number | null;
  /** ISO time it last changed (a bucket's: when it was made), null for a folder but one with `files`. */
  modified: string | null;
  storage_class: string;
  /** In Glacier or Deep Archive: it needs a restore before it can be read. */
  archived: boolean;
  /** The type it's counted under ('csv' for a.csv.gz), '' for a folder. */
  type: string;
  /** Every type a '.csv' search word finds it by. */
  types: string[];
  /** How many files a folder holds, when it was found by that: its size and date are then its files' too. */
  files?: number | null;
}

/** One fact about a file in its Details (GET /api/s3/details): `time` is ISO UTC, written in the reader's zone. */
export interface DetailFact {
  label: string;
  value: string;
  hint: string;
  time: string;
  tone: "" | "warn" | "ok";
  copies: boolean;
}

export interface DetailGroup {
  title: string;
  facts: DetailFact[];
}

export interface Pair {
  key: string;
  value: string;
}

/** One of the four numbers Details leads with; `icon` is 'size', 'class', 'cost' or 'lock'. */
export interface Tile {
  icon: string;
  label: string;
  value: string;
  sub: string;
  tone: "" | "warn" | "ok";
}

/** Something worth doing about the file, with the command that does it (to copy; nothing runs it). */
export interface Advice {
  level: "warn" | "info";
  headline: string;
  detail: string;
  command: string;
}

/** A time in the file's life, ISO UTC. */
export interface Moment {
  label: string;
  time: string;
  is_future: boolean;
  tone: "" | "warn" | "ok";
}

/** Code that uses the file: Python, or a shell line for the AWS CLI. */
export interface CodeSample {
  label: string;
  language: "python" | "shell";
  code: string;
  note: string;
}

/** What S3 says about a file (GET /api/s3/details): tiles, advice, moments, code, facts, metadata and tags. */
export interface ObjectDetails {
  uri: string;
  groups: DetailGroup[];
  metadata: Pair[];
  /** null when the role can't read them; `tags_note` says why. */
  tags: Pair[] | null;
  tags_note: string;
  summary: Tile[];
  advice: Advice[];
  moments: Moment[];
  samples: CodeSample[];
  console: string;
  price_note: string;
}

/** One step of the path above the list. */
export interface Crumb {
  label: string;
  uri: string;
}

/** One page of a folder (GET /api/s3/folder): its entries in S3's order, and where the next page starts. */
export interface FolderPage {
  uri: string;
  bucket: string;
  prefix: string;
  deep: boolean;
  crumbs: Crumb[];
  entries: BrowsedEntry[];
  more: boolean;
  token: string | null;
  console: string;
  error: string;
  error_code: string;
  explanation: string;
  /** The last key the page holds: where the rest of the folder starts (POST /api/s3/listing). */
  after: string;
}

/** A range of keys a listing left: after the first, up to and including the second (null: to the end). */
export type KeyRange = [string, string | null];

/** A batch of entries from a listing ('entries') or a search ('found') on many threads. */
export interface EntriesEvent {
  entries: BrowsedEntry[];
}

/** How far a listing on many threads got ('listed'): the ranges left when it stopped at its limit. */
export interface ListedEvent {
  complete: boolean;
  remaining: KeyRange[];
  listed: number;
  requests: number;
}

/**
 * How far a search below a folder got ('searched'): keys read, names found, and what it stopped at, when it did:
 * 'found' (the most matches it sends), 'scanned' (the most keys it reads) or '' (it read everything, or was stopped).
 */
export interface SearchedEvent {
  complete: boolean;
  scanned: number;
  found: number;
  requests: number;
  capped: "" | "found" | "scanned";
}

/** Where a pasted path goes (GET /api/s3/open). */
export interface OpenedPath {
  folder: string;
  file: string;
  notice: string;
}

/** A folder's names that start with some text (GET /api/s3/lookup). */
export interface LookedUp {
  uri: string;
  text: string;
  asked: boolean;
  entries: BrowsedEntry[];
}
