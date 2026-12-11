// The model for every AI call unless a caller picks one. OPENAI_MODEL in hPanel
// changes it without a deploy. (gpt-5-mini, used until Dec 2026, was retired by
// OpenAI and now answers 404 "model_not_found".)
export const DEFAULT_MODEL = "gpt-5.4-mini";

// The model for page audits and message matches, where the visitor waits.
// OPENAI_AUDIT_MODEL / OPENAI_AUDIT_REASONING in hPanel change it without a deploy (an empty reasoning value sends none,
// which non-reasoning models need). Chosen on 11 Dec 2026 by running two real
// pages through each candidate: gpt-5.4-mini (low) wrote findings as specific
// as the old single call in ~14-17s for all three parts, against ~34s for one
// big call; gpt-5.4-nano was no faster; gpt-4.1-mini reported things it can't
// see in page text (layout shift, fold position).
export const AUDIT_MODEL = "gpt-5.4-mini";
export const AUDIT_REASONING = "low";

export function auditModelOptions() {
  return {
    model: process.env.OPENAI_AUDIT_MODEL || AUDIT_MODEL,
    reasoningEffort: process.env.OPENAI_AUDIT_REASONING ?? AUDIT_REASONING,
  };
}

// timeoutMs aborts the call, so a slow model can't run a request past the
// host's cutoff. model / reasoningEffort override the default for one call
// (reasoningEffort only applies to reasoning models such as gpt-5.4-mini).
async function callOpenAIChat(messages, { timeoutMs, model, reasoningEffort } = {}) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response;
  try {
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: model || process.env.OPENAI_MODEL || DEFAULT_MODEL,
        messages,
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    if (controller?.signal.aborted) throw new Error("AI analysis timed out");
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`AI analysis failed [${response.status}]: ${errorText}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;

  if (!content) {
    throw new Error("No response from AI model");
  }

  try {
    const cleaned = content.replace(/```(?:json)?\s*/g, "").replace(/```\s*/g, "").trim();
    return JSON.parse(cleaned);
  } catch {
    throw new Error("Failed to parse AI analysis results");
  }
}

export async function callOpenAI(prompt, { timeoutMs, model, reasoningEffort } = {}) {
  return callOpenAIChat([
    {
      role: "system",
      content:
        "You are a senior CRO (Conversion Rate Optimization) expert. You analyze web pages for friction points and provide specific, actionable recommendations. Always return valid JSON only, no markdown formatting or code blocks.",
    },
    { role: "user", content: prompt },
  ], { timeoutMs, model, reasoningEffort });
}

// Same contract as callOpenAI, but the user message also carries an image —
// used for screenshot-based audits where there's no scraped page text at all.
const VISION_SYSTEM_PROMPT =
  "You are a senior product designer and CRO expert. You analyze product screenshots for UX friction points and provide specific, actionable recommendations. Always return valid JSON only, no markdown formatting or code blocks.";

export async function callOpenAIVision(prompt, imageDataUrl, { timeoutMs } = {}) {
  return callOpenAIChat(
    [
      { role: "system", content: VISION_SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: imageDataUrl } },
        ],
      },
    ],
    { timeoutMs },
  );
}

// Several images in one message, in the order given (an App audit flow's
// screens). detail "low" keeps a many-image call fast and cheap.
export async function callOpenAIVisionMulti(prompt, imageDataUrls, { detail = "auto", timeoutMs } = {}) {
  return callOpenAIChat(
    [
      { role: "system", content: VISION_SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          ...imageDataUrls.map((url) => ({ type: "image_url", image_url: { url, detail } })),
        ],
      },
    ],
    { timeoutMs },
  );
}
