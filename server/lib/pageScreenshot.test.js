import { describe, it, expect, vi, beforeEach } from "vitest";
import { storePageScreenshot, downloadImage } from "./pageScreenshot.js";

const fetchMock = vi.fn();
global.fetch = fetchMock;
const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
const privateLookup = async () => [{ address: "10.0.0.5", family: 4 }];

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const REMOTE = "https://storage.firecrawl.example/shot.png";

function imageResponse(bytes, { type = "image/png", status = 200 } = {}) {
  return new Response(bytes, { status, headers: { "content-type": type } });
}

describe("downloadImage", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("returns the image as a data URL", async () => {
    fetchMock.mockResolvedValue(imageResponse(PNG));
    const dataUrl = await downloadImage(REMOTE, { lookup: publicLookup });
    expect(dataUrl).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
  });

  it("refuses an address on a private network without fetching it", async () => {
    await expect(downloadImage(REMOTE, { lookup: privateLookup })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a response that isn't an image", async () => {
    fetchMock.mockResolvedValue(imageResponse("<html></html>", { type: "text/html" }));
    await expect(downloadImage(REMOTE, { lookup: publicLookup })).rejects.toThrow(/not an image/i);
  });

  it("stops reading past 8 MB", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream({
      pull(c) {
        if (sent++ < 9) c.enqueue(chunk);
        else c.close();
      },
    });
    fetchMock.mockResolvedValue(new Response(stream, { headers: { "content-type": "image/png" } }));
    await expect(downloadImage(REMOTE, { lookup: publicLookup })).rejects.toThrow(/too large/i);
  });

  it("gives up on a download that never finishes", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await expect(downloadImage(REMOTE, { lookup: publicLookup, timeoutMs: 50 })).rejects.toThrow(/timed out/i);
  });
});

describe("storePageScreenshot", () => {
  it("saves the downloaded screenshot and returns our own path", async () => {
    const download = vi.fn(async () => "data:image/png;base64,AAAA");
    const save = vi.fn(() => "/uploads/app-audits/abc.png");
    await expect(storePageScreenshot(REMOTE, { download, save })).resolves.toBe("/uploads/app-audits/abc.png");
    expect(download).toHaveBeenCalledWith(REMOTE);
    expect(save).toHaveBeenCalledWith("data:image/png;base64,AAAA");
  });

  it("keeps the provider's link when the download fails, so the audit still shows it for now", async () => {
    const download = vi.fn(async () => {
      throw new Error("boom");
    });
    const save = vi.fn();
    await expect(storePageScreenshot(REMOTE, { download, save })).resolves.toBe(REMOTE);
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps the provider's link when the file isn't a valid image", async () => {
    const download = vi.fn(async () => "data:image/png;base64,AAAA");
    const save = vi.fn(() => {
      throw new Error("That file isn't a valid image");
    });
    await expect(storePageScreenshot(REMOTE, { download, save })).resolves.toBe(REMOTE);
  });

  it("does nothing without a screenshot", async () => {
    const download = vi.fn();
    await expect(storePageScreenshot(null, { download })).resolves.toBeNull();
    expect(download).not.toHaveBeenCalled();
  });
});
