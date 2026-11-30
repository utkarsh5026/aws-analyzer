/**
 * A help() group's title as the page shows it. The Views name their groups with an emoji first ('🩺 When something
 * goes wrong', 'λ Functions'), which the notebook's help() keeps; the page draws a line icon in its place, so it
 * splits the title into that mark and the words.
 */

export interface GroupTitle {
  /** The emoji or symbol the title starts with, without its variation selector ('' when it has none). */
  mark: string;
  words: string;
}

const LEADING_MARK = /^(\p{Extended_Pictographic}|[←-⯿]|λ)️?\s+/u;

export function groupTitle(title: string): GroupTitle {
  const found = LEADING_MARK.exec(title);
  if (!found) return { mark: "", words: title };
  return { mark: found[1] ?? "", words: title.slice(found[0].length) };
}
