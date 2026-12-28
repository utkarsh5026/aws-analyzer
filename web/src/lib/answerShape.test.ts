import { describe, expect, it } from "vitest";
import type { InlineNode, MarkdownNode } from "../blocks/bedrockTypes";
import { firstSentence, headlineWords, pointsSpan, shapeOf, wordsOf } from "./answerShape";

const text = (words: string): InlineNode => ({ t: "text", text: words, cited: false });
const bold = (words: string): InlineNode => ({ t: "strong", children: [text(words)] });
const code = (words: string): InlineNode => ({ t: "code", children: [text(words)] });
const mark = (words: string): InlineNode => ({ t: "mark", text: words });
const p = (...children: InlineNode[]): MarkdownNode => ({ t: "p", children });
const h = (words: string, level = 3): MarkdownNode => ({ t: "h", level, children: [text(words)] });
const list = (...items: MarkdownNode[][]): MarkdownNode => ({
  t: "list",
  ordered: false,
  start: 1,
  loose: false,
  items,
});
const FILE_LINES = 26;

describe("firstSentence", () => {
  const cut = (...nodes: InlineNode[]) => firstSentence(nodes).map(wordsOf);

  it("cuts after the first full stop that ends one, not inside a name or a number", () => {
    expect(cut(text("etl.py takes 1.5 s. Then it stops."))).toEqual(["etl.py takes 1.5 s.", "Then it stops."]);
    expect(cut(text("Reads "), code("a. b"), text(" once. And more"))).toEqual(["Reads a. b once.", "And more"]);
  });

  it("ends at a bold sentence, and keeps the citation after it", () => {
    expect(cut(bold("It fails."), text(" Because."))).toEqual(["It fails.", "Because."]);
    const [head, rest] = firstSentence([text("Saves twice. "), mark("1"), text(" Then more.")]);
    expect(head.at(-1)).toEqual(mark("1"));
    expect(wordsOf(rest)).toBe("Then more.");
  });

  it("takes it all when it's one sentence", () => {
    expect(cut(bold("An order"), text(" stops it"))).toEqual(["An order stops it", ""]);
  });
});

describe("shapeOf", () => {
  const answer = [
    p(bold("It saves every order twice"), text(" [1]. Into the warehouse, then DynamoDB.")),
    list(
      [p(bold("Line 19: opens a connection for each file."), text(" It's inside the loop."))],
      [p(text("The order is saved on line 21 "), mark("2"), text(". It waits."))],
      [p(text("Nothing is grouped"))],
    ),
    h("Worth knowing"),
    list([p(text("One."))], [p(text("Two."))]),
    h("What I'd change first"),
    p(text("Check the order.")),
  ];

  it("gives the headline, a point per line and the sections to fold", () => {
    const shape = shapeOf(answer, FILE_LINES);
    expect(wordsOf(shape.headline)).toBe("It saves every order twice [1].");
    expect(wordsOf(shape.sub)).toBe("Into the warehouse, then DynamoDB.");
    expect(shape.points.map((point) => [point.lines?.first, wordsOf(point.title)])).toEqual([
      [19, "Opens a connection for each file"],
      [21, "The order is saved"],
      [undefined, "Nothing is grouped"],
    ]);
    expect(shape.points[1]?.detail).toEqual([p(text("It waits."), text(" "), mark("2"))]);
    expect(shape.sections.map((each) => [wordsOf(each.title), each.count])).toEqual([
      ["Worth knowing", 2],
      ["What I'd change first", 0],
    ]);
    expect(headlineWords(shape)).toBe("It saves every order twice [1].");
    expect(pointsSpan(shape.points)).toEqual({ first: 19, last: 21 });
  });

  it("puts a headline's full stop before the citation it ends with", () => {
    const { headline } = shapeOf([p(text("It saves twice "), mark("1"), text(". More."))], FILE_LINES);
    expect(headline).toEqual([text("It saves twice. "), mark("1")]);
    expect(wordsOf([text("On line 22 "), mark("1"), text(".")])).toBe("On line 22.");
  });

  it("finds the points under a heading too, and keeps the heading", () => {
    const shape = shapeOf([p(text("It saves.")), h("Step by step"), list([p(text("Line 20 loops."))])], FILE_LINES);
    expect(wordsOf(shape.pointsTitle)).toBe("Step by step");
    expect(shape.points).toHaveLength(1);
    expect(shape.sections).toEqual([]);
  });

  it("leaves a list that names no lines, or lines past the file's end, as it's written", () => {
    const plain = list([p(text("One"))], [p(text("Two, line 900"))]);
    const shape = shapeOf([p(text("It saves.")), plain], FILE_LINES);
    expect(shape.points).toEqual([]);
    expect(shape.text).toEqual([plain]);
  });

  it("keeps an opening too long for a headline as a paragraph", () => {
    const long = p(text(`${"word ".repeat(60)}ends.`));
    const shape = shapeOf([long, p(text("More."))], FILE_LINES);
    expect(shape.headline).toEqual([]);
    expect(shape.text).toHaveLength(2);
    expect(headlineWords(shape)).toContain("word word");
  });

  it("shapes an answer that opens with a heading, or has nothing", () => {
    const shape = shapeOf([h("Why"), p(text("Because."))], FILE_LINES);
    expect(shape.headline).toEqual([]);
    expect(shape.sections).toHaveLength(1);
    expect(headlineWords(shapeOf([], FILE_LINES))).toBe("");
    expect(pointsSpan([])).toBeNull();
  });
});
