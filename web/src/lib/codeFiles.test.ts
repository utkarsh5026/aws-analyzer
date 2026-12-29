import { describe, expect, it } from "vitest";
import { fileLook } from "./codeFiles";

describe("a file's icon", () => {
  it.each([
    ["app/etl.py", "python", "blue"],
    ["src/index.mjs", "javascript", "yellow"],
    ["src/App.tsx", "react", "blue"],
    ["order-fulfilment.asl.json", "json", "yellow"],
    ["TEMPLATE.YAML", "yaml", "purple"],
    ["requirements.txt", "text", "grey"],
    ["lib/_psycopg.cpython-311-x86_64-linux-gnu.so", "binary", "grey"],
  ])("%s goes by its extension, in any case", (path, mark, tone) => {
    expect(fileLook(path)).toMatchObject({ mark, tone });
  });

  it("goes by the whole name for files known by it", () => {
    expect(fileLook("service/Dockerfile").label).toBe("Docker");
    expect(fileLook("package.json").mark).toBe("npm");
    expect(fileLook("boto3-1.34.dist-info/METADATA").mark).toBe("text");
  });

  it("is a plain file for what it doesn't know, with or without an extension", () => {
    expect(fileLook("data.qqq").mark).toBe("file");
    expect(fileLook("folder.py/notes").mark).toBe("file");
  });
});
