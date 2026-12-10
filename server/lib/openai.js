// timeoutMs aborts the call, so a slow model can't run a request past
// Hostinger's 120s cutoff (used by App audit flows, which run several calls).
async function callOpenAIChat(messages, { timeoutMs } = {}) {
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
      body: JSON.stringify({ model: "gpt-5-mini", messages }),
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

export async function callOpenAI(prompt, { timeoutMs } = {}) {
  return callOpenAIChat([
    {
      role: "system",
      content:
        "You are a senior CRO (Conversion Rate Optimization) expert. You analyze web pages for friction points and provide specific, actionable recommendations. Always return valid JSON only, no markdown formatting or code blocks.",
    },
    { role: "user", content: prompt },
  ], { timeoutMs });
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
