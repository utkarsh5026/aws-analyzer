import { expect, it } from "vitest";
import { parseLineQuery } from "./lineQuery";
import cases from "./lineQuery.cases.json";

it.each(cases)("reads $search as the server does", ({ search, words, matching }) => {
  const query = parseLineQuery(search);
  expect(query.words).toEqual(words);
  for (const [text, isMatch] of Object.entries(matching)) expect([text, query.matches(text)]).toEqual([text, isMatch]);
});
