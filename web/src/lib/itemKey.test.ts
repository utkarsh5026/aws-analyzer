import { describe, expect, it } from "vitest";
import { keyParts, namedParts, s3Parts, sharedStart, shortened, shortIds, withoutStart } from "./itemKey";

const RUN = "6513270e-269e-4d37-b2a7-4de452e6b438";

describe("a key made of parts", () => {
  it("names each part by the attribute that holds it, a padded number too", () => {
    const fields = [
      { name: "run", text: RUN },
      { name: "sequence", text: "4" },
    ];
    expect(keyParts(`${RUN}#000004#other`, fields)).toEqual([
      { name: "run", text: RUN },
      { name: "sequence", text: "000004" },
      { name: "", text: "other" },
    ]);
  });

  it("leaves a plain or a short key whole", () => {
    expect(keyParts("PROFILE", [])).toEqual([{ name: "", text: "PROFILE" }]);
    expect(keyParts("ORDER#1", [{ name: "amount", text: "1" }])).toEqual([{ name: "", text: "ORDER#1" }]);
  });

  it("gives two parts of the same value two attributes", () => {
    const parts = namedParts(
      ["7", "7"],
      ["a", "b"].map((name) => ({ name, text: "7" })),
    );
    expect(parts.map(({ name }) => name)).toEqual(["a", "b"]);
  });
});

describe("what every key starts with", () => {
  it("ends with a part, never inside one", () => {
    expect(sharedStart([`${RUN}#2026-12-30#1`, `${RUN}#2026-12-31#1`])).toBe(`${RUN}#`);
    expect(withoutStart(`${RUN}#2026`, `${RUN}#`)).toBe("…2026");
  });

  it("is left in when it's short, or there's one key", () => {
    expect(sharedStart(["ORDER#1", "ORDER#2"])).toBe("");
    expect(sharedStart([`${RUN}#1`])).toBe("");
  });
});

it("says a message in a line by its file and the start of its IDs", () => {
  expect(shortened(`Wrote s3://acme/a/b/${RUN}.json (9 bytes)\nmore`)).toBe("Wrote …/6513270e….json (9 bytes)");
  expect(shortIds(`${RUN}#4`)).toBe("6513270e…#4");
});

it("finds the S3 files in a text, without the full stop after one", () => {
  const parts = s3Parts("Read s3://acme/a.zip. Then s3://acme/b.zip");
  expect(parts.filter(({ isFile }) => isFile).map(({ text }) => text)).toEqual(["s3://acme/a.zip", "s3://acme/b.zip"]);
  expect(parts.map(({ text }) => text).join("")).toBe("Read s3://acme/a.zip. Then s3://acme/b.zip");
});
