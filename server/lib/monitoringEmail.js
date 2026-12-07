// The email a site owner gets when a scheduled check finds a score drop or a
// new critical issue. Issue titles come from the AI's reading of a third-party
// page, so they are escaped before going into HTML.

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Strip newlines so a title can't break the plain-text layout or a header.
function oneLine(value) {
  return String(value).replace(/[\r\n]+/g, " ").trim();
}

export function buildMonitoringAlertEmail({ domain, previousScore, newScore, scoreDelta, newCriticalIssueTitles, appUrl }) {
  const site = oneLine(domain);
  const dropped = scoreDelta < 0;
  const titles = newCriticalIssueTitles.map(oneLine);
  const monitoringUrl = `${String(appUrl || "https://app.genuinecro.com").replace(/\/+$/, "")}/monitoring`;

  const subject = dropped
    ? `${site}: conversion score dropped ${Math.abs(scoreDelta)} points`
    : `${site}: new critical issue${titles.length > 1 ? "s" : ""} found`;

  const scoreLine = `Score: ${previousScore} → ${newScore} (${scoreDelta > 0 ? "+" : ""}${scoreDelta} points)`;

  const textParts = [
    `Your scheduled GenuineCRO check of ${site} found a change.`,
    "",
    scoreLine,
  ];
  if (titles.length > 0) {
    textParts.push("", `New critical issue${titles.length > 1 ? "s" : ""}:`, ...titles.map((t) => `- ${t}`));
  }
  textParts.push(
    "",
    `See the details: ${monitoringUrl}`,
    "",
    `You get this because monitoring is on for ${site}. Turn it off on the Monitoring page to stop these emails.`,
  );

  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;line-height:1.5">
<p>Your scheduled GenuineCRO check of <strong>${escapeHtml(site)}</strong> found a change.</p>
<p>Score: ${escapeHtml(previousScore)} &rarr; <strong>${escapeHtml(newScore)}</strong> (${scoreDelta > 0 ? "+" : ""}${escapeHtml(scoreDelta)} points)</p>
${titles.length > 0 ? `<p>New critical issue${titles.length > 1 ? "s" : ""}:</p><ul>${titles.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>` : ""}
<p><a href="${escapeHtml(monitoringUrl)}">See the details in GenuineCRO</a></p>
<p style="color:#666;font-size:12px">You get this because monitoring is on for ${escapeHtml(site)}. Turn it off on the Monitoring page to stop these emails.</p>
</body></html>`;

  return { subject, text: textParts.join("\n"), html };
}
