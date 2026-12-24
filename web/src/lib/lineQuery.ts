/**
 * The words typed to search live lines, read as the server reads a search (cloudwatch_logs/analysis/search.py): every
 * word in the line, in any order and any case; "quotes" keep a phrase together, OR (in capitals) tries either side and
 * -word leaves lines out. lineQuery.cases.json, written by Python, holds the cases both are checked against.
 */

const TOKEN = /(-?)"([^"]*)"|(\S+)/g;
const EITHER = "OR";

interface Side {
  wanted: string[];
  excluded: string[];
}

export interface LineQuery {
  /** The texts looked for, for the list to mark. */
  words: string[];
  matches: (text: string) => boolean;
}

function sideMatches(side: Side, text: string): boolean {
  return side.wanted.every((word) => text.includes(word)) && !side.excluded.some((word) => text.includes(word));
}

function addWord(side: Side, word: string, isExcluded: boolean): void {
  if (word) (isExcluded ? side.excluded : side.wanted).push(word.toLowerCase());
}

/** A search box's text as a query; an empty one matches every line, and nothing typed is an error. */
export function parseLineQuery(text: string): LineQuery {
  let side: Side = { wanted: [], excluded: [] };
  const read = [side];
  for (const [, minus, phrase, word] of text.matchAll(TOKEN)) {
    if (word === EITHER) {
      side = { wanted: [], excluded: [] };
      read.push(side);
    } else if (word === undefined) {
      addWord(side, phrase ?? "", Boolean(minus));
    } else {
      const isExcluded = word.startsWith("-") && word.length > 1;
      addWord(side, isExcluded ? word.replace(/^-+/, "") : word.replace(/^"+|"+$/g, ""), isExcluded);
    }
  }
  const sides = read.filter((each) => each.wanted.length || each.excluded.length);
  return {
    words: [...new Set(sides.flatMap((each) => each.wanted))],
    matches: (line) => {
      const lowered = line.toLowerCase();
      return !sides.length || sides.some((each) => sideMatches(each, lowered));
    },
  };
}
