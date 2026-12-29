/**
 * The columns someone picked for a table, kept in the browser by the table's name, so it opens on them the next time.
 * Browser storage can be full or turned off: then a pick lasts until the page is left.
 */

const STORED_AS = "aa-ddb-columns";
const TABLES_KEPT = 100;

type Choices = Record<string, string[]>;

function readChoices(): Choices {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORED_AS) ?? "{}");
    return kept !== null && typeof kept === "object" && !Array.isArray(kept) ? (kept as Choices) : {};
  } catch {
    return {};
  }
}

/** The columns kept for a table, those it still has; null when none were picked. */
export function keptColumns(table: string, columns: string[]): string[] | null {
  const kept = readChoices()[table];
  if (!Array.isArray(kept)) return null;
  const known = new Set(columns);
  const still = kept.filter((column) => known.has(column));
  return still.length ? still : null;
}

/** Keeps a pick; null forgets it. The tables picked for longest ago are dropped past `TABLES_KEPT`. */
export function keepColumns(table: string, columns: string[] | null): void {
  const { [table]: _dropped, ...others } = readChoices();
  const entries = Object.entries(others);
  if (columns) entries.push([table, columns]);
  try {
    localStorage.setItem(STORED_AS, JSON.stringify(Object.fromEntries(entries.slice(-TABLES_KEPT))));
  } catch {
    return;
  }
}
