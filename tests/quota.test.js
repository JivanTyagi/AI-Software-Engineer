import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { initGemini, callGemini } from "../src/utils/gemini.js";
import { applyQuotaDelay, waitForGemini } from "../src/utils/geminiQuota.js";

delete process.env.GEMINI_REQUESTS_PER_MINUTE;

test("all callers share the reported cooldown, including fractional seconds", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const client = initGemini("fixture");
  const starts = [];
  client.models.generateContent = async () => {
    starts.push(Date.now());
    if (starts.length === 1) {
      const error = new Error(JSON.stringify({error: {
        message: "Please retry in 43.065115817s.",
        details: [{retryDelay: "43s"}]
      }}));
      error.status = 429;
      throw error;
    }
    return { text: '{"ok":true}', candidates: [{finishReason:"STOP"}] };
  };
  const run = () => callGemini({ model: "test-model", systemPrompt: "test", userPrompt: "test" });
  const first = run();
  await flush();
  const second = run();
  t.mock.timers.tick(44065);
  await flush();
  assert.deepEqual(starts, [1000]);
  t.mock.timers.tick(1);
  await flush();
  assert.deepEqual(starts, [1000, 45066]);
  t.mock.timers.tick(4286);
  await flush();
  assert.deepEqual(starts, [1000, 45066, 49352]);
  assert.ok((await first).parsed.ok && (await second).parsed.ok);
});

test("quota without a delay backs off and cancellation interrupts the wait", async () => {
  assert.equal(applyQuotaDelay("other", new Error("Too many requests"), 1), 60);
  const controller = new AbortController();
  const waiting = waitForGemini("other", controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
});

test("daily limits do not trigger rapid retries", () => {
  assert.throws(() => applyQuotaDelay("daily", new Error("Requests per day exceeded"), 1), /daily quota/);
});
