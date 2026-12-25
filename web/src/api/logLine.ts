/** A log's line as server/log_lines.py sends it; `is_telling` when it's among those that say what went wrong. */
export interface WrittenLine {
  at: string;
  text: string;
  level: string;
  is_telling?: boolean;
}
