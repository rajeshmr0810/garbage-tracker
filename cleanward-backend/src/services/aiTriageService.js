/**
 * Optional AI garbage detection / photo auto-triage client.
 * Connects to an external FastAPI + YOLO service when AI_SERVICE_URL is set.
 * When not running, honestly returns `manual_review` status (no fabricated predictions).
 */
export async function analyzeOverflowPhoto(photoUrlOrData, metadata = {}) {
  const aiUrl = (process.env.AI_SERVICE_URL || "").trim().replace(/\/$/, "");
  if (!aiUrl || !photoUrlOrData) {
    return {
      status: "manual_review",
      provider: "none",
      suggestedSeverity: null,
      labels: [],
      confidence: null,
      note: aiUrl
        ? "No photo attached for automated detection."
        : "Optional YOLO AI service not running — queued for admin manual review."
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${aiUrl}/detect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image: photoUrlOrData,
        category: metadata.category || "",
        areaId: metadata.areaId || ""
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`AI service returned ${res.status}`);
    }
    const data = await res.json();
    return {
      status: data.flagged ? "ai_flagged" : "ai_checked",
      provider: data.model || "yolo",
      suggestedSeverity: data.suggestedSeverity || null,
      labels: Array.isArray(data.labels) ? data.labels.slice(0, 8) : [],
      confidence: typeof data.confidence === "number" ? data.confidence : null,
      note: data.note || "Analyzed by external AI detection service."
    };
  } catch (err) {
    return {
      status: "manual_review",
      provider: "unreachable",
      suggestedSeverity: null,
      labels: [],
      confidence: null,
      note: `AI service unavailable (${err.message}); queued for manual review.`
    };
  }
}
