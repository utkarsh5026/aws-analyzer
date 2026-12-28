/**
 * What a function's code calls it, when a search or a name found nothing: its closest words, each a link that looks
 * for that one instead.
 */

interface CloseWordsProps {
  words: string[];
  to: (word: string) => string;
}

export function CloseWords({ words, to }: CloseWordsProps) {
  if (!words.length) return null;
  return (
    <p class="aa-code-close tw:m-0">
      {"Did you mean "}
      {words.map((word, at) => (
        <span key={word}>
          {at ? " or " : ""}
          <a class="tw:font-mono" href={to(word)}>
            {word}
          </a>
        </span>
      ))}
      ?
    </p>
  );
}
