import { describe, expect, it } from "vitest";
import { pollAddress } from "./poll";

describe("pollAddress", () => {
  it("asks the stream's poll for what's after the message given, keeping its parameters", () => {
    expect(pollAddress("api/live/lambda_functions/lines?name=orders-etl", 4)).toBe(
      "api/live/lambda_functions/lines/poll?name=orders-etl&after=4",
    );
  });

  it("works for a stream without parameters", () => {
    expect(pollAddress("api/live/lambda_functions/activity", 0)).toBe(
      "api/live/lambda_functions/activity/poll?after=0",
    );
  });
});
