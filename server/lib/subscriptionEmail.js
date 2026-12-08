// The confirmation a customer gets after cancelling their plan in the app
// (promised by the Cancellations and refunds policy).

const PLAN_LABELS = { pro: "Pro", agency: "Agency" };

function formatDate(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

export function buildCancellationEmail({ planName, accessUntil, appUrl }) {
  const plan = PLAN_LABELS[String(planName || "").toLowerCase()] || "paid";
  const until = formatDate(accessUntil);
  const subscriptionUrl = `${String(appUrl || "https://app.genuinecro.com").replace(/\/+$/, "")}/subscription`;

  const accessLine = until
    ? `You keep your ${plan} features until ${until}. After that your account moves to the Free plan.`
    : `Your account has moved to the Free plan.`;

  const subject = `Your GenuineCRO ${plan} plan is cancelled`;
  const text = [
    `We've cancelled your GenuineCRO ${plan} subscription. You won't be charged again.`,
    "",
    accessLine,
    "Your audits and reports stay in your account.",
    "",
    `Changed your mind? You can subscribe again any time: ${subscriptionUrl}`,
    "",
    "Didn't cancel this yourself? Reply to this email and we'll look into it.",
  ].join("\n");

  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;line-height:1.5">
<p>We've cancelled your GenuineCRO <strong>${plan}</strong> subscription. You won't be charged again.</p>
<p>${accessLine}<br>Your audits and reports stay in your account.</p>
<p>Changed your mind? <a href="${subscriptionUrl}">You can subscribe again any time</a>.</p>
<p style="color:#666;font-size:12px">Didn't cancel this yourself? Reply to this email and we'll look into it.</p>
</body></html>`;

  return { subject, text, html };
}
