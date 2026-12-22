/**
 * A headline number written the way a report writes it ("1,204", "$12.40", "98.5%", "3.2 GB"), taken apart so it can
 * count up and still read the same at every step. Pure. A date, a name with a digit in it or two numbers in one
 * value aren't counted: a half-way date means nothing.
 */

export interface CountedText {
  before: string;
  value: number;
  after: string;
  decimals: number;
  hasCommas: boolean;
}

const COUNTED = /^([~≈<>$\s]*)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\D*)$/;

/** The number in a text and what's written round it, or null when the text isn't one number to count. */
export function readCount(text: string): CountedText | null {
  const found = COUNTED.exec(text);
  if (!found) return null;
  const [, before = "", whole = "", fraction = "", after = ""] = found;
  const value = Number(`${whole.replaceAll(",", "")}${fraction}`);
  const isWorthCounting = value > 0 && !/^-|\bago\b/.test(after);
  if (!isWorthCounting) return null;
  return { before, value, after, decimals: Math.max(0, fraction.length - 1), hasCommas: whole.includes(",") };
}

/** The text with its number at `value`, in the shape it's written in at the end. */
export function writeCount(count: CountedText, value: number): string {
  const number = value.toLocaleString("en-US", {
    minimumFractionDigits: count.decimals,
    maximumFractionDigits: count.decimals,
    useGrouping: count.hasCommas,
  });
  return `${count.before}${number}${count.after}`;
}
