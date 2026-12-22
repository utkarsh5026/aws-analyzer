import { crc32, deflateRawSync, gzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { CantOpen, isArchive, openArchive, type PackedFile, paxFields, safePath } from "./archive";

interface Member {
  path: string;
  text: string;
  flags?: number;
  method?: number;
  /** What the list says about its size, when that isn't true. */
  says?: number;
  mode?: number;
}

function zipOf(members: Member[]): File {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const { path, text, flags = 0, method = 8, says, mode = 0 } of members) {
    const name = Buffer.from(path);
    const bytes = Buffer.from(text);
    const packed = method === 8 ? deflateRawSync(bytes) : bytes;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc32(bytes), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(says ?? bytes.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE((mode << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, name, packed);
    list.push(entry, name);
    offset += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(Buffer.concat(list).length, 12);
  end.writeUInt32LE(offset, 16);
  return new File([Buffer.concat([...parts, ...list, end])], "week-51.zip");
}

function tarOf(members: { path: string; text: string; type?: string }[]): Buffer {
  const blocks = members.flatMap(({ path, text, type = "0" }) => {
    const head = Buffer.alloc(512);
    head.write(path, 0);
    head.write(text.length.toString(8).padStart(11, "0"), 124);
    head.write(type, 156);
    head.write("ustar\u000000", 257);
    const body = Buffer.alloc(Math.ceil(text.length / 512) * 512);
    body.write(text);
    return [head, body];
  });
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

async function textOf(file: PackedFile | undefined): Promise<string> {
  const parts: BlobPart[] = [];
  if (file) for await (const chunk of file.bytes()) parts.push(chunk);
  return new Blob(parts).text();
}

test("which names are archives", () => {
  expect(["a.zip", "a.TAR.GZ", "a.tgz", "a.tar"].every(isArchive)).toBe(true);
  expect(["a.csv.gz", "a.7z", "zip"].some(isArchive)).toBe(false);
});

test("a zip opens to its files, without the one folder they're all in", async () => {
  const zip = zipOf([
    { path: "export/", text: "" },
    { path: "export/orders/a.csv", text: "id\n1\n" },
    { path: "export/été.txt", text: "stored", method: 0 },
    { path: "__MACOSX/export/._a.csv", text: "x" },
  ]);
  const archive = await openArchive(zip);
  expect(archive.files.map((file) => file.path)).toEqual(["orders/a.csv", "été.txt", "__MACOSX/export/._a.csv"]);
  expect(archive.folder).toBe("export");
  expect(await textOf(archive.files[0])).toBe("id\n1\n");
  expect(await textOf(archive.files[1])).toBe("stored");
});

test("files that would land outside the folder, and links, are left out and counted", async () => {
  const archive = await openArchive(
    zipOf([
      { path: "ok.csv", text: "1" },
      { path: "../../etc/passwd", text: "x" },
      { path: "/abs.txt", text: "x" },
      { path: "a\\..\\..\\b.txt", text: "x" },
      { path: "link", text: "/etc/passwd", mode: 0xa1ff },
    ]),
  );
  expect(archive.files.map((file) => file.path)).toEqual(["ok.csv"]);
  expect(archive.unsafe).toBe(4);
  expect(archive.folder).toBe("week-51");
  expect(safePath("./a//b/./c.txt")).toBe("a/b/c.txt");
});

test("a file that unpacks to more than it said stops", async () => {
  const archive = await openArchive(zipOf([{ path: "bomb.txt", text: "0".repeat(100_000), says: 10 }]));
  await expect(textOf(archive.files[0])).rejects.toThrow("bomb.txt is damaged");
});

test("what can't be opened says why", async () => {
  await expect(openArchive(zipOf([{ path: "a", text: "x", flags: 1 }]))).rejects.toThrow("It needs a password");
  await expect(openArchive(zipOf([{ path: "a", text: "x", method: 12 }]))).rejects.toThrow("a browser can't open");
  await expect(openArchive(zipOf([]))).rejects.toThrow("There are no files in it");
  await expect(openArchive(new File(["not a zip"], "a.zip"))).rejects.toBeInstanceOf(CantOpen);
  await expect(openArchive(new File(["not a tar"], "a.tar.gz"))).rejects.toBeInstanceOf(CantOpen);
  const cut = await zipOf([{ path: "a.csv", text: "x" }]).arrayBuffer();
  await expect(openArchive(new File([cut.slice(0, 40)], "a.zip"))).rejects.toBeInstanceOf(CantOpen);
});

test("a .tar.gz opens too, with long names and links", async () => {
  const long = `deep/${"x".repeat(120)}.csv`;
  const line = ` path=${long}\n`;
  const header = `${line.length + 3}${line}`;
  const tar = tarOf([
    { path: "pax", text: header, type: "x" },
    { path: "short", text: "long name" },
    { path: "b.txt", text: "b" },
    { path: "ln", text: "", type: "2" },
  ]);
  const archive = await openArchive(new File([gzipSync(tar)], "logs.tgz"));
  expect(archive.files.map((file) => file.path)).toEqual([long, "b.txt"]);
  expect(await textOf(archive.files[0])).toBe("long name");
  expect(archive.unsafe).toBe(1);
  expect(paxFields("12 size=100\n")).toEqual({ size: "100" });
});
