/**
 * Clearing out copies as a list the reader ticks: which files are ticked, what they add up to, the script that deletes
 * them, and the ribbons that join the folders holding the same files. Pure, so Vitest checks it.
 */

import type { CopyGroup, FolderTie } from "../api/s3looks";

/** The key each group keeps, by the group's place, where the reader changed the server's choice. */
export type Kept = Record<number, string>;

const KEYS_PER_CALL = 1000;

export function keptOf(group: CopyGroup, index: number, kept: Kept): string {
  return kept[index] ?? group.files[0]?.key ?? "";
}

/** 'a/b/file.csv' -> 'a/b/', 'file.csv' -> ''. */
export function folderOfKey(key: string): string {
  return key.slice(0, key.lastIndexOf("/") + 1);
}

export function nameOfKey(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1);
}

/** Every copy there is: each group's files but the one it keeps. */
export function everyCopy(groups: CopyGroup[], kept: Kept): string[] {
  return groups.flatMap((group, index) =>
    group.files.map((file) => file.key).filter((key) => key !== keptOf(group, index, kept)),
  );
}

export interface Ticked {
  files: number;
  size: number;
  cost: number;
}

/** What the ticked copies add up to; the file a group keeps never counts. */
export function tickedTotal(groups: CopyGroup[], ticked: ReadonlySet<string>, kept: Kept): Ticked {
  const total = { files: 0, size: 0, cost: 0 };
  groups.forEach((group, index) => {
    const copies = Math.max(1, group.files.length + group.more - 1);
    for (const file of group.files) {
      if (file.key === keptOf(group, index, kept) || !ticked.has(file.key)) continue;
      total.files += 1;
      total.size += group.size;
      total.cost += group.cost_month / copies;
    }
  });
  return total;
}

function pythonText(text: string): string {
  return JSON.stringify(text);
}

/**
 * A Python script that deletes the ticked copies, after showing them and asking: it checks each group's kept file is
 * still there first, so a copy is never the last one.
 */
export function deleteScript(bucket: string, groups: CopyGroup[], ticked: ReadonlySet<string>, kept: Kept): string {
  const plan = groups.flatMap((group, index) => {
    const keep = keptOf(group, index, kept);
    const copies = group.files.map((file) => file.key).filter((key) => key !== keep && ticked.has(key));
    return copies.length ? [{ keep, copies }] : [];
  });
  const rows = plan.map(
    ({ keep, copies }) => `    ${pythonText(keep)}: [${copies.map((key) => pythonText(key)).join(", ")}],`,
  );
  return `${[
    `"""Deletes copies from ${bucket}, once the file each is a copy of is found to be there."""`,
    "",
    "import boto3",
    "",
    `BUCKET = ${pythonText(bucket)}`,
    "COPIES = {  # the file kept: its copies",
    ...rows,
    "}",
    "",
    's3 = boto3.client("s3")',
    "for kept in COPIES:",
    "    s3.head_object(Bucket=BUCKET, Key=kept)",
    "keys = [key for copies in COPIES.values() for key in copies]",
    'print("\\n".join(keys))',
    'if input(f"Delete these {len(keys)} files? (yes) ") == "yes":',
    `    for start in range(0, len(keys), ${KEYS_PER_CALL}):`,
    `        batch = [{"Key": key} for key in keys[start:start + ${KEYS_PER_CALL}]]`,
    '        answer = s3.delete_objects(Bucket=BUCKET, Delete={"Objects": batch, "Quiet": True})',
    '        for error in answer.get("Errors", []):',
    '            print("Not deleted:", error["Key"], error["Message"])',
  ].join("\n")}\n`;
}

export interface Mirror {
  source: string;
  target: string;
}

/** 'orders/dt=1/' and 'backup/orders/dt=1/' -> 'orders/' and 'backup/orders/': the folders without what they end in alike. */
function withoutSharedEnd(tie: FolderTie): Mirror {
  const source = tie.source.split("/").slice(0, -1);
  const target = tie.target.split("/").slice(0, -1);
  while (source.length > 1 && target.length > 1 && source.at(-1) === target.at(-1)) {
    source.pop();
    target.pop();
  }
  const asFolder = (parts: string[]) => (parts.length ? `${parts.join("/")}/` : "");
  return { source: asFolder(source), target: asFolder(target) };
}

/** The two folders that mirror each other most, by the bytes they share; null when copies sit in one folder. */
export function mirrorOf(ties: FolderTie[]): Mirror | null {
  const found = new Map<string, Mirror & { size: number }>();
  for (const tie of ties) {
    const mirror = withoutSharedEnd(tie);
    if (mirror.source === mirror.target) continue;
    const key = `${mirror.source}|${mirror.target}`;
    const size = (found.get(key)?.size ?? 0) + tie.copies.size;
    found.set(key, { ...mirror, size });
  }
  const [largest] = [...found.values()].sort((a, b) => b.size - a.size);
  return largest ? { source: largest.source, target: largest.target } : null;
}

export interface FlowNode {
  folder: string;
  size: number;
  y: number;
  height: number;
}

export interface Ribbon {
  tie: FolderTie;
  /** Where it leaves the left column and lands on the right one, and how thick it is there. */
  from: number;
  to: number;
  thickness: number;
}

export interface Flow {
  left: FlowNode[];
  right: FlowNode[];
  ribbons: Ribbon[];
  height: number;
}

const GAP = 12;
const SMALLEST_NODE = 30;

function columnOf(ties: FolderTie[], folderOf: (tie: FolderTie) => string, scale: number): FlowNode[] {
  const sizes = new Map<string, number>();
  for (const tie of ties) sizes.set(folderOf(tie), (sizes.get(folderOf(tie)) ?? 0) + tie.copies.size);
  let y = 0;
  return [...sizes.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([folder, size]) => {
      const node = { folder, size, y, height: Math.max(SMALLEST_NODE, size * scale) };
      y += node.height + GAP;
      return node;
    });
}

function heightOf(nodes: FlowNode[]): number {
  const last = nodes.at(-1);
  return last ? last.y + last.height : 0;
}

function centred(nodes: FlowNode[], height: number): FlowNode[] {
  const shift = (height - heightOf(nodes)) / 2;
  return nodes.map((node) => ({ ...node, y: node.y + shift }));
}

/** 'orders/dt=2026-12-01/' at depth 1 -> 'orders/': partitions of one folder drawn as that folder. */
export function folderAt(folder: string, depth: number): string {
  const parts = folder.split("/").filter(Boolean).slice(0, depth);
  return parts.length ? `${parts.join("/")}/` : "";
}

/** The ties added up by the folders `depth` levels down, the most copied bytes first. */
export function tiesAt(ties: FolderTie[], depth: number): FolderTie[] {
  const found = new Map<string, FolderTie>();
  for (const tie of ties) {
    const source = folderAt(tie.source, depth);
    const target = folderAt(tie.target, depth);
    const same = found.get(`${source}\n${target}`) ?? { source, target, copies: { count: 0, size: 0 }, cost: 0 };
    same.copies = { count: same.copies.count + tie.copies.count, size: same.copies.size + tie.copies.size };
    same.cost += tie.cost;
    found.set(`${source}\n${target}`, same);
  }
  return [...found.values()].sort((a, b) => b.copies.size - a.copies.size);
}

/** The folders that keep files on the left, those that hold the copies on the right, joined by ribbons, in `room` pixels. */
export function flowOf(ties: FolderTie[], room: number): Flow {
  const total = ties.reduce((sum, tie) => sum + tie.copies.size, 0) || 1;
  const left = columnOf(ties, (tie) => tie.source, room / total);
  const right = columnOf(ties, (tie) => tie.target, room / total);
  const height = Math.max(heightOf(left), heightOf(right));
  const [starts, ends] = [centred(left, height), centred(right, height)];
  const used = new Map<string, number>();
  const take = (side: string, node: FlowNode | undefined, thickness: number) => {
    if (!node) return 0;
    const key = `${side}${node.folder}`;
    const before = used.get(key) ?? 0;
    used.set(key, before + thickness);
    const filled = node.size * (room / total);
    return node.y + Math.max(0, (node.height - filled) / 2) + before + thickness / 2;
  };
  const ribbons = ties.map((tie) => {
    const thickness = Math.max(1.5, (tie.copies.size * room) / total);
    const start = starts.find((node) => node.folder === tie.source);
    const end = ends.find((node) => node.folder === tie.target);
    return { tie, thickness, from: take("a", start, thickness), to: take("b", end, thickness) };
  });
  return { left: starts, right: ends, ribbons, height };
}
