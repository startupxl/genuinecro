import express from "express";
import { buildMessageMatchPrompt } from "../lib/messageMatchPrompt.js";
import { generateHeuristicMessageMatch } from "../lib/heuristicMessageMatch.js";
import { callOpenAI, auditModelOptions } from "../lib/openai.js";
import { deadlineFor, aiTimeLeft } from "../lib/timeBudget.js";
import { validateTargetUrl, UnsafeUrlError } from "../lib/ssrf.js";
import { fetchPage, PageFetchError } from "../lib/pageFetcher.js";
import { reportServerError } from "../lib/errorTracking.js";

const router = express.Router();

router.post("/check", async (req, res) => {
  try {
    const { url, sourceMessage } = req.body;

    if (!url) {
      return res.status(400).json({ success: false, error: "URL is required" });
    }
    if (!sourceMessage || !sourceMessage.trim()) {
      return res.status(400).json({ success: false, error: "Source message is required" });
    }

    if (typeof url !== "string") {
      return res.status(400).json({ success: false, error: "URL is required" });
    }

    let formattedUrl = url.trim();
    if (!formattedUrl.startsWith("http://") && !formattedUrl.startsWith("https://")) {
      formattedUrl = `https://${formattedUrl}`;
    }
    try {
      validateTargetUrl(formattedUrl);
    } catch (err) {
      if (err instanceof UnsafeUrlError) {
        return res.status(400).json({ success: false, error: "That URL can't be scanned. Use a public http(s) address." });
      }
      throw err;
    }

    let markdown;
    try {
      ({ markdown } = await fetchPage(formattedUrl));
    } catch (err) {
      if (err instanceof PageFetchError) {
        return res.status(err.status).json({ success: false, error: err.message });
      }
      throw err;
    }

    const prompt = buildMessageMatchPrompt(sourceMessage.trim(), markdown, formattedUrl);

    let result;
    try {
      const aiMs = aiTimeLeft(deadlineFor(req));
      if (!aiMs) throw new Error("no time left for the AI check");
      const aiData = await callOpenAI(prompt, { timeoutMs: aiMs, ...auditModelOptions() });
      result = {
        url: formattedUrl,
        sourceMessage: sourceMessage.trim(),
        matchScore: aiData.matchScore ?? 50,
        verdict: aiData.verdict || "Partial Match",
        pageHeadline: aiData.pageHeadline || "",
        alignedElements: aiData.alignedElements || [],
        misalignedElements: aiData.misalignedElements || [],
        recommendations: aiData.recommendations || [],
      };
    } catch (err) {
      console.log("AI message match unavailable, using heuristic checker:", err.message);
      result = generateHeuristicMessageMatch(sourceMessage.trim(), markdown, formattedUrl);
    }

    res.json({ success: true, data: result });
  } catch (error) {
    console.error("Message match error:", error);
    reportServerError(error, req);
    res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Message match check failed" });
  }
});

export default router;
