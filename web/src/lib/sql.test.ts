import { describe, expect, it } from "vitest";
import { sqlPieces } from "./sql";

const styleOf = (sql: string, text: string) => sqlPieces(sql).find((piece) => piece.text === text)?.style;

describe("SQL in colour", () => {
  it("keeps every character", () => {
    const sql = "SELECT a, 'it''s' -- <b>\nFROM \"x y\".t /* open";
    expect(
      sqlPieces(sql)
        .map((piece) => piece.text)
        .join(""),
    ).toBe(sql);
  });

  it("tells words, strings, numbers, calls and comments apart", () => {
    const sql = "select count(*) from sales.orders where dt = '2026-01-01' limit 10 -- all";
    expect(styleOf(sql, "select")).toBe("tok-keyword");
    expect(styleOf(sql, "count")).toBe("tok-function");
    expect(styleOf(sql, "sales")).toBe("");
    expect(styleOf("select * from sales.order", "order")).toBe("");
    expect(styleOf(sql, "'2026-01-01'")).toBe("tok-string");
    expect(styleOf(sql, "10")).toBe("tok-number");
    expect(styleOf(sql, "-- all")).toBe("tok-comment");
  });
});
