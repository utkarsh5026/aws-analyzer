/**
 * Finding a quoted piece of an answer in the text the page shows. The marker quotes the answer's markdown, so only
 * letters and digits are compared. `findQuote` is pure; `paintQuotes` marks what it finds with the browser's own
 * highlights, which change nothing in the page.
 */

export interface Spot {
  /** Which of the texts, and where in it. */
  text: number;
  offset: number;
}

const CITATION = /\[\d+\]/g;
const IS_WORD = /[\p{L}\p{N}]/u;

/** A quote as it reads on the page: without markdown's marks and the citations. */
export const plainQuote = (quote: string) =>
  quote
    .replace(CITATION, "")
    .replace(/[*`]/g, "")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();

/** Where `quote` starts and ends in these texts, read one after another; null when it isn't there. */
export function findQuote(texts: string[], quote: string): { from: Spot; to: Spot } | null {
  const wanted = [...quote.replace(CITATION, "").toLowerCase()].filter((letter) => IS_WORD.test(letter)).join("");
  if (!wanted) return null;
  let letters = "";
  const spots: Spot[] = [];
  texts.forEach((words, text) => {
    for (let offset = 0; offset < words.length; offset += 1) {
      const letter = words[offset]?.toLowerCase() ?? "";
      if (letter.length !== 1 || !IS_WORD.test(letter)) continue;
      letters += letter;
      spots.push({ text, offset });
    }
  });
  const start = letters.indexOf(wanted);
  const from = spots[start];
  const last = spots[start + wanted.length - 1];
  return from && last ? { from, to: { text: last.text, offset: last.offset + 1 } } : null;
}

function textNodes(box: HTMLElement): Text[] {
  const skipsCitations = (node: Node) =>
    node.parentElement?.closest("[data-citation]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, skipsCitations);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/** Paints the quotes found in `box` under a highlight's name (::highlight(name) in the stylesheet). */
export function paintQuotes(box: HTMLElement, name: string, quotes: string[]): void {
  if (!("highlights" in CSS)) return;
  const nodes = textNodes(box);
  const texts = nodes.map((node) => node.data);
  const ranges = quotes.flatMap((quote) => {
    const found = findQuote(texts, quote);
    const from = found && nodes[found.from.text];
    const to = found && nodes[found.to.text];
    if (!found || !from || !to) return [];
    const range = new Range();
    range.setStart(from, found.from.offset);
    range.setEnd(to, found.to.offset);
    return [range];
  });
  CSS.highlights.set(name, new Highlight(...ranges));
}
