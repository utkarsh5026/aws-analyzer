import { describe, expect, it } from "vitest";
import { afreshAddress, plainAddress, ReadStore } from "./readStore";

const LIST = "api/stepfunctions/executions/orders?days=7";

function read(store: ReadStore, address: string, data: string) {
  store.keep(store.send(address), data);
}

describe("addresses", () => {
  it("leaves out what asks afresh, wherever it is", () => {
    expect(plainAddress(`${LIST}&refresh=true&n=3`)).toBe(LIST);
    expect(plainAddress("api/kb/files?refresh=true&n=1")).toBe("api/kb/files");
    expect(plainAddress("api/a?refresh=true&days=7")).toBe("api/a?days=7");
    expect(plainAddress("api/a?step=list&refresh=true&days=7")).toBe("api/a?step=list&days=7");
  });

  it("keeps an n= of the thing's own", () => {
    expect(plainAddress("api/dynamodb/schema/orders?n=100")).toBe("api/dynamodb/schema/orders?n=100");
  });

  it("asks afresh once", () => {
    expect(afreshAddress("api/a")).toBe("api/a?refresh=true");
    expect(afreshAddress(LIST)).toBe(`${LIST}&refresh=true`);
    expect(afreshAddress(`${LIST}&refresh=true&n=1`)).toBe(`${LIST}&refresh=true&n=1`);
  });
});

describe("the store", () => {
  it("shows the newest answer after coming back, not the first one", () => {
    const store = new ReadStore();
    read(store, LIST, "old");
    read(store, `${LIST}&refresh=true&n=1`, "new");
    expect(store.dataAt(LIST)).toBe("new");
    expect(store.isDue(LIST, null)).toBe(false);
  });

  it("asks again when Read again is pressed with a number used before", () => {
    const store = new ReadStore();
    read(store, `${LIST}&refresh=true&n=1`, "first visit");
    expect(store.isDue(`${LIST}&refresh=true&n=1`, LIST)).toBe(true);
    expect(store.isDue(`${LIST}&refresh=true&n=1`, null)).toBe(false);
  });

  it("reads what's out of date afresh, and shows it meanwhile", () => {
    const store = new ReadStore();
    read(store, LIST, "old");
    store.outdate("api/stepfunctions/");
    expect(store.dataAt(LIST)).toBe("old");
    expect(store.isDue(LIST, null)).toBe(true);
    const sent = store.send(LIST);
    expect(sent.address).toBe(`${LIST}&refresh=true`);
    store.keep(sent, "new");
    expect(store.isDue(LIST, null)).toBe(false);
    expect(store.send(LIST).address).toBe(LIST);
  });

  it("asks afresh for what wasn't read yet when it was said to be out of date", () => {
    const store = new ReadStore();
    store.outdate("api/stepfunctions/");
    expect(store.send(LIST).address).toBe(`${LIST}&refresh=true`);
    expect(store.send("api/lambda_functions/x").address).toBe("api/lambda_functions/x");
  });

  it("never lets a slow older answer replace a newer one", () => {
    const store = new ReadStore();
    const slow = store.send(LIST);
    store.outdate("api/stepfunctions/");
    const fast = store.send(LIST);
    store.keep(fast, "new");
    store.keep(slow, "old");
    expect(store.dataAt(LIST)).toBe("new");
  });

  it("still counts an answer asked for before the outdating as out of date", () => {
    const store = new ReadStore();
    const slow = store.send(LIST);
    store.outdate(LIST);
    store.keep(slow, "old");
    expect(store.isCurrent(LIST)).toBe(false);
  });

  it("shares a request on its way only until what it reads is out of date", () => {
    const store = new ReadStore();
    const sent = store.send(LIST);
    expect(store.isStillGood(sent)).toBe(true);
    store.outdate("api/stepfunctions/");
    expect(store.isStillGood(sent)).toBe(false);
    expect(store.isStillGood(store.send(LIST))).toBe(true);
  });

  it("forgets by prefix", () => {
    const store = new ReadStore();
    read(store, LIST, "old");
    store.forget("api/stepfunctions/");
    expect(store.dataAt(LIST)).toBeNull();
  });
});
