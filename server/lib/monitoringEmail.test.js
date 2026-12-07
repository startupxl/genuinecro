import { describe, it, expect } from "vitest";
import { buildMonitoringAlertEmail } from "./monitoringEmail.js";

const base = { domain: "shop.example", previousScore: 72, newScore: 61, scoreDelta: -11, newCriticalIssueTitles: [], appUrl: "https://app.genuinecro.com/" };

describe("buildMonitoringAlertEmail", () => {
  it("leads with the score drop", () => {
    const email = buildMonitoringAlertEmail(base);
    expect(email.subject).toBe("shop.example: conversion score dropped 11 points");
    expect(email.text).toContain("Score: 72 → 61 (-11 points)");
    expect(email.text).toContain("https://app.genuinecro.com/monitoring");
    expect(email.text).toContain("Turn it off on the Monitoring page");
  });

  it("names new critical issues", () => {
    const email = buildMonitoringAlertEmail({ ...base, newScore: 74, scoreDelta: 2, newCriticalIssueTitles: ["Hidden checkout button", "Broken form"] });
    expect(email.subject).toBe("shop.example: new critical issues found");
    expect(email.text).toContain("- Hidden checkout button\n- Broken form");
    expect(email.html).toContain("<li>Broken form</li>");
  });

  it("escapes issue titles in the HTML and keeps them on one line", () => {
    const email = buildMonitoringAlertEmail({ ...base, newCriticalIssueTitles: ['<img src=x onerror="alert(1)">\nBcc: x@evil.test'] });
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; Bcc: x@evil.test");
    expect(email.text).toContain('- <img src=x onerror="alert(1)"> Bcc: x@evil.test');
  });
});
