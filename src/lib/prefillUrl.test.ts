import { describe, it, expect } from "vitest";
import { parsePrefillUrl } from "./prefillUrl";

describe("parsePrefillUrl", () => {
  it("adds https:// to a bare domain with a path", () => {
    expect(parsePrefillUrl("?url=yourstore.com/products/best-seller")).toBe("https://yourstore.com/products/best-seller");
  });

  it("keeps an http(s) URL as typed, including its query", () => {
    expect(parsePrefillUrl("?url=" + encodeURIComponent("http://shop.example.com/p?id=4&c=red"))).toBe("http://shop.example.com/p?id=4&c=red");
    expect(parsePrefillUrl("?url=https%3A%2F%2Fexample.com")).toBe("https://example.com/");
  });

  it("trims whitespace", () => {
    expect(parsePrefillUrl("?url=%20%20example.com%20")).toBe("https://example.com/");
  });

  it("returns undefined when the param is missing or empty", () => {
    expect(parsePrefillUrl("")).toBeUndefined();
    expect(parsePrefillUrl("?utm_source=site")).toBeUndefined();
    expect(parsePrefillUrl("?url=")).toBeUndefined();
    expect(parsePrefillUrl("?url=%20")).toBeUndefined();
  });

  it("rejects non-web schemes", () => {
    expect(parsePrefillUrl("?url=" + encodeURIComponent("javascript:alert(1)"))).toBeUndefined();
    expect(parsePrefillUrl("?url=" + encodeURIComponent("data:text/html,hi"))).toBeUndefined();
    expect(parsePrefillUrl("?url=" + encodeURIComponent("ftp://example.com/file"))).toBeUndefined();
  });

  it("rejects things that are not a site address", () => {
    expect(parsePrefillUrl("?url=hello")).toBeUndefined();
    expect(parsePrefillUrl("?url=" + encodeURIComponent("not a url.com"))).toBeUndefined();
  });

  it("rejects overly long values", () => {
    expect(parsePrefillUrl("?url=example.com/" + "a".repeat(2100))).toBeUndefined();
  });
});
