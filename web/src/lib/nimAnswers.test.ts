import { describe, expect, it } from "vitest";
import type { PageFinding } from "../api/errors";
import { plainText } from "../blocks/findingParts";
import type { Part } from "../blocks/types";
import {
  commandsIn,
  errorAsks,
  FIRST,
  firstStep,
  moodOfAnswer,
  type NimAnswer,
  type NimAsk,
  textWords,
  wordCount,
  wordStep,
} from "./nimAnswers";

const COMMAND = "aws logs put-retention-policy --log-group-name etl --retention-in-days 30";
const FIX: Part[] = [{ text: "Set one: " }, { call: COMMAND, action: { call: COMMAND, cli: true } }];

function finding(level: string, headline: string, ...points: Part[][]): PageFinding {
  return { level, message: headline, headline: [{ text: headline }], points, actions: [] } as PageFinding;
}

function answerOf(ask: NimAsk | undefined): NimAnswer {
  if (!ask || !("answer" in ask)) throw new Error("no answer");
  return ask.answer;
}

describe("firstStep", () => {
  it("answers with the first warning, its points and its command", () => {
    const [ask] = firstStep([finding("warn", "Logs are kept forever", FIX), finding("info", "A newer runtime")]);
    const answer = answerOf(ask);
    expect(answer.question).toBe(FIRST);
    expect(plainText(answer.headline)).toBe("Start with this: Logs are kept forever");
    expect(answer.points).toEqual([FIX]);
    expect(commandsIn(answer.points[0] ?? []).map((action) => action.call)).toEqual([COMMAND]);
    expect(moodOfAnswer(answer)).toBe("worried");
  });

  it("says how many are left after it", () => {
    const last = (count: number) =>
      plainText(
        answerOf(firstStep(Array.from({ length: count }, () => finding("warn", "Fix me")))[0]).points.at(-1) ?? [],
      );
    expect(last(2)).toBe("One more thing to fix after that.");
    expect(last(4)).toBe("3 more things to fix after that.");
  });

  it("isn't offered with nothing to fix", () => {
    expect(firstStep([finding("info", "A newer runtime")])).toEqual([]);
    expect(firstStep(undefined)).toEqual([]);
  });
});

describe("errorAsks", () => {
  const first = (words: string) => errorAsks(words)[0]?.question;

  it("tells this page's server from AWS", () => {
    expect(errorAsks("Failed to fetch").map((ask) => ask.question)).toEqual([
      "How do I get it back?",
      "Did I lose anything?",
    ]);
    expect(commandsIn(answerOf(errorAsks("Failed to fetch")[0]).points.flat())[0]?.call).toBe("aws-analyzer serve");
    expect(first('Could not connect to the endpoint URL: "https://s3.nowhere-1.amazonaws.com/"')).toBe(
      "What does this mean?",
    );
  });

  it("knows a pause, a slow answer, a sign-in and a name that isn't there", () => {
    expect(first("ThrottlingException: Rate exceeded")).toBe("Is something broken?");
    expect(first("Read timed out.")).toBe("What can I do?");
    expect(first("ExpiredToken: The security token included in the request is expired")).toBe(
      "How do I sign in again?",
    );
    expect(first("There's no function called etl in us-east-1")).toBe("What can I check?");
  });

  it("offers nothing for an error it doesn't know", () => {
    expect(errorAsks("ValueError: 7x isn't a time")).toEqual([]);
  });
});

describe("words", () => {
  it("cuts a text into words that put together give it back", () => {
    const text = " Lambda tries it 3 times, ";
    expect(textWords(text).join("")).toBe(text);
    expect(textWords(text)).toHaveLength(5);
  });

  it("counts a call as one", () => {
    expect(wordCount(FIX)).toBe(3);
  });

  it("speeds up for a long answer", () => {
    expect(wordStep(10)).toBe(26);
    expect(wordStep(200)).toBe(8);
    expect(wordStep(0)).toBe(26);
  });
});
