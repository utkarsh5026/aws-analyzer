/**
 * The pure side of the VPC's Can it connect? page: its address, the destinations offered as quick picks, the words
 * for an answer and a path, and which steps a path shows open.
 */

import type { ReachAnswer, ReachPath, SourceChoice, StepVerdict } from "../api/vpc";

export const VPC = "vpc";
export const CONNECT_PAGE = "connect";
export const ANYWHERE = "internet";

/** The destinations most connections are about, as [what reach() reads, the words on the button]. */
export const DESTINATION_PICKS: [string, string][] = [
  [ANYWHERE, "The internet"],
  ["s3", "S3"],
  ["dynamodb", "DynamoDB"],
  ["secretsmanager", "Secrets Manager"],
  ["bedrock-runtime", "Bedrock"],
];

/** Can it connect? from `source` to `to`, run at once when `run`. */
export function connectPage(source: string, to: string, run = true): string {
  const filled = Object.entries({ source, to, run: run ? "1" : "" }).filter(([, value]) => value !== "");
  return `#/${VPC}/${CONNECT_PAGE}?${new URLSearchParams(filled).toString()}`;
}

const ANSWER_LABELS: Record<ReachAnswer, string> = {
  yes: "It can connect",
  no: "It can't connect",
  partly: "Partly",
  unknown: "Couldn't tell",
};

/** The small label over the answer's sentence. */
export function answerLabel(answer: ReachAnswer): string {
  return ANSWER_LABELS[answer] ?? answer;
}

const VERDICT_WORDS: Record<StepVerdict, string> = {
  ok: "Lets it through",
  blocked: "Stops it",
  unknown: "Couldn't read",
};

/** What a step does, in two or three words. */
export function verdictWords(verdict: StepVerdict): string {
  return VERDICT_WORDS[verdict] ?? verdict;
}

/** A path's heading: the subnet's name (or ID) and its zone. */
export function pathTitle(path: ReachPath): string {
  const name = path.subnet_name || path.subnet_id || "Outside a VPC";
  return path.zone ? `${name} · ${path.zone}` : name;
}

/** The blocked paths first, then the ones that couldn't be read, then the open ones; else as sent. */
export function pathsInOrder(paths: ReachPath[]): ReachPath[] {
  const rank: Record<StepVerdict, number> = { blocked: 0, unknown: 1, ok: 2 };
  return paths
    .map((path, place) => ({ path, place }))
    .sort((a, b) => {
      const byVerdict = (rank[a.path.verdict] ?? 3) - (rank[b.path.verdict] ?? 3);
      return byVerdict || a.place - b.place;
    })
    .map(({ path }) => path);
}

/** Whether a path starts open: every one that didn't get through, or the only one. */
export function opensFirst(path: ReachPath, count: number): boolean {
  return count === 1 || path.verdict !== "ok";
}

/** The choices that match what's typed, by name, at most `most`. */
export function matchingSources(sources: SourceChoice[], typed: string, most = 8): SourceChoice[] {
  const words = typed.trim().toLowerCase();
  const fits = words ? sources.filter((s) => s.ref.toLowerCase().includes(words)) : sources;
  return fits.slice(0, most);
}
