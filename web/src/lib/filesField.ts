/**
 * Files in a field of size bands by age bands (api/s3space.ts's Landscape): what each edge adds up to, and which files a
 * pick lists: one cell's, the largest, the newest, the oldest, or the big and old ones. Pure, so Vitest checks it.
 */

import type { ListedFile } from "../api/s3looks";
import type { FieldCell, Landscape } from "../api/s3space";

/** The first band of the big ones (100 MB and up) and of the old ones (3 months and older). */
const BIG_FROM = 4;
const OLD_FROM = 4;

export type PickKind = "largest" | "newest" | "oldest" | "bigold" | "cell";

export interface Pick {
  kind: PickKind;
  /** The cell picked, for a 'cell'. */
  size: number;
  age: number;
}

export interface Band {
  size: number;
  age: number;
}

export const PICKS: { kind: PickKind; label: string }[] = [
  { kind: "largest", label: "Largest" },
  { kind: "newest", label: "Newest" },
  { kind: "oldest", label: "Oldest" },
  { kind: "bigold", label: "Big and old" },
];

/** The pick an address's `ranking` names, the largest when it names none. */
export function pickOf(ranking: string | undefined): Pick {
  const found = PICKS.find((pick) => pick.kind === ranking);
  return { kind: found?.kind ?? "largest", size: 0, age: 0 };
}

export function cellAt(field: Landscape, size: number, age: number): FieldCell | undefined {
  return field.cells.find((cell) => cell.size_band === size && cell.age_band === age);
}

/** The bytes of every size band and of every age band. */
export function axisTotals(field: Landscape): { bySize: number[]; byAge: number[] } {
  const bySize = field.sizes.map(() => 0);
  const byAge = field.ages.map(() => 0);
  for (const cell of field.cells) {
    bySize[cell.size_band] = (bySize[cell.size_band] ?? 0) + cell.size;
    byAge[cell.age_band] = (byAge[cell.age_band] ?? 0) + cell.size;
  }
  return { bySize, byAge };
}

/** Whether a cell is lit by a pick: its own, the big and old corner, or every one for a ranking. */
export function isIn(pick: Pick, band: Band): boolean {
  if (pick.kind === "cell") return pick.size === band.size && pick.age === band.age;
  if (pick.kind === "bigold") return band.size >= BIG_FROM && band.age >= OLD_FROM;
  return true;
}

/** '1 to 5 GB, last changed 3 to 12 months ago'. */
export function bandWords(field: Landscape, band: Band): string {
  const age = field.ages[band.age] ?? "";
  const when = age === "today" || age.startsWith("this") ? age : `${age} ago`;
  return `${field.sizes[band.size] ?? ""}, last changed ${when}`;
}

export interface PickedFiles {
  title: string;
  note: string;
  files: ListedFile[];
}

function counted(shown: number, all: number): string {
  if (shown >= all) return `${all.toLocaleString("en-US")} ${all === 1 ? "file" : "files"}`;
  return `the largest ${shown} of ${all.toLocaleString("en-US")}`;
}

/** The files a pick lists, with what to call them. */
export function filesOfPick(field: Landscape, pick: Pick): PickedFiles {
  if (pick.kind === "cell") {
    const cell = cellAt(field, pick.size, pick.age);
    const files = cell?.largest ?? [];
    return { title: `Files ${bandWords(field, pick)}`, note: counted(files.length, cell?.files ?? 0), files };
  }
  if (pick.kind === "bigold") {
    const cells = field.cells.filter((cell) => isIn(pick, { size: cell.size_band, age: cell.age_band }));
    const files = cells.flatMap((cell) => cell.largest).sort((a, b) => b.size - a.size);
    const all = cells.reduce((sum, cell) => sum + cell.files, 0);
    return { title: "Over 100 MB and unchanged for 3 months", note: counted(files.length, all), files };
  }
  const files = field[pick.kind];
  const titles = { largest: "The largest files", newest: "The newest files", oldest: "The oldest files" };
  return { title: titles[pick.kind], note: `the first ${files.length}`, files };
}
