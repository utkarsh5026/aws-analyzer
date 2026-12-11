import { describe, expect, it } from "vitest";
import { jobEventsPath, jobSocketPath, liveParams, liveSocketPath, socketUrl } from "./socket";

describe("socketUrl", () => {
  it("puts the path beside the page, over wss: for an https: page", () => {
    expect(socketUrl("api/jobs/a/socket?after=0", "https://x.notebook.aws/proxy/8766/#/s3/summary")).toBe(
      "wss://x.notebook.aws/proxy/8766/api/jobs/a/socket?after=0",
    );
  });

  it("uses ws: for an http: page", () => {
    expect(socketUrl("api/jobs/a/socket", "http://127.0.0.1:8766/")).toBe("ws://127.0.0.1:8766/api/jobs/a/socket");
  });
});

describe("job addresses", () => {
  it("asks for the events after the one given", () => {
    expect(jobSocketPath("j 1", 4)).toBe("api/jobs/j%201/socket?after=4");
    expect(jobEventsPath("j1", 0)).toBe("api/jobs/j1/events");
    expect(jobEventsPath("j1", 7)).toBe("api/jobs/j1/events?after=7");
  });
});

describe("liveSocketPath", () => {
  it("puts /socket after the feed and keeps its parameters", () => {
    expect(liveSocketPath("api/live/lambda_functions/lines?name=etl")).toBe(
      "api/live/lambda_functions/lines/socket?name=etl",
    );
    expect(liveSocketPath("api/live/lambda_functions/activity")).toBe("api/live/lambda_functions/activity/socket");
  });
});

describe("liveParams", () => {
  it("reads a live stream's parameters from its address, for the socket's first message", () => {
    expect(liveParams("api/live/lambda_functions/lines?name=orders+etl")).toEqual({ name: "orders etl" });
    expect(liveParams("api/live/lambda_functions/activity")).toEqual({});
  });
});
