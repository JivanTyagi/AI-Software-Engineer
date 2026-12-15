import timers from "node:timers/promises";

// All agents using the same model in this process share a request clock.
const nextStart = new Map();

export async function waitForGemini(model, signal) {
  const rpm = Number(process.env.GEMINI_REQUESTS_PER_MINUTE || 14);
  if (!Number.isSafeInteger(rpm) || rpm < 1) {
    throw new Error("GEMINI_REQUESTS_PER_MINUTE must be a positive integer");
  }
  while (true) {
    signal?.throwIfAborted();
    const now = Date.now();
    const remaining = (nextStart.get(model) || 0) - now;
    if (remaining <= 0) {
      nextStart.set(model, now + Math.ceil(60000 / rpm));
      return;
    }
    // Recheck on wakeup in case another project took the slot or received a 429.
    await timers.setTimeout(remaining, undefined, { signal });
  }
}

export function applyQuotaDelay(model, error, attempt) {
  let info;
  try { info = JSON.parse(error.message)?.error; } catch { /* Plain text SDK error */ }
  const details = info?.details || error.details || [];
  const message = info?.message || error.message || "";
  const violations = details.flatMap(d => d.violations || []);
  if (violations.some(v => /perday/i.test(v.quotaId) || Number(v.quotaValue) === 0)
      || /per day|daily quota|limit:\s*0\b/i.test(message)) {
    throw new Error("Gemini daily quota exhausted or unavailable. Check your project limits before retrying.");
  }

  const delay = details.find(d => d.retryDelay)?.retryDelay;
  const seconds = Math.max(
    Number(String(delay).match(/^([\d.]+)s$/)?.[1] || 0),
    Number(message.match(/retry in\s+([\d.]+)s/i)?.[1] || 0),
    Number(error.headers?.get?.("retry-after")) || 0
  );
  const waitMs = Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds * 1000) + 1000
    : 60000 * attempt;
  if (waitMs > 300000) throw new Error("Gemini quota exceeded. Check project limits and retry later.");
  const now = Date.now();
  const until = Math.max(nextStart.get(model) || 0, now + waitMs);
  nextStart.set(model, until);
  return Math.ceil((until - now) / 1000);
}
