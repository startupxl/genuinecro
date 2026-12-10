import { describe, it, expect } from "vitest";
import { fitWithin } from "./imageDownscale";

describe("fitWithin", () => {
  it("leaves an image that already fits unchanged", () => {
    expect(fitWithin(375, 812, 1440, 4096)).toEqual({ width: 375, height: 812 });
  });

  it("scales a wide image down to the max width, keeping its aspect ratio", () => {
    expect(fitWithin(2880, 1800, 1440, 4096)).toEqual({ width: 1440, height: 900 });
  });

  it("scales a very tall page down to the max height", () => {
    expect(fitWithin(1440, 8192, 1440, 4096)).toEqual({ width: 720, height: 4096 });
  });

  it("applies whichever limit is tighter", () => {
    expect(fitWithin(2880, 16384, 1440, 4096)).toEqual({ width: 720, height: 4096 });
  });
});
