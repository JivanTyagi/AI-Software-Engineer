import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { mkdtempSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initGemini } from "../src/utils/gemini.js";
import { resolveSandboxFile } from "../src/utils/sandboxManager.js";
import { createCheckpointer, buildGraph } from "../src/config/graph.js";
import { startProject, resumeProject, cancelProject, recentEvents, provideHumanInput, getRunStatus } from "../server/services/graphRunner.js";
import store from "../dashboard/src/store/projectStore.js";

process.env.REDIS_URL = "";
process.env.GEMINI_REQUESTS_PER_MINUTE = "60000"; // Fixture responses only
const client = initGemini("mock");
const clarify = async () => ({
  text: JSON.stringify({status: "needs_clarification", questions: ["What color?"]}),
  candidates: [{finishReason: "STOP"}],
  usageMetadata: {promptTokenCount: 12, candidatesTokenCount: 8},
});
async function until(predicate) {
  for (let i = 0; i < 150; i++) {
    if (predicate()) return;
    await wait(20);
  }
  assert.fail("Timed out waiting for graph state");
}

test("separate input prompts, late dashboard connection, cancellation and checkpoint retry", async () => {
  client.models.generateContent = clarify;
  const [a,b] = ["project-aa", "project-bb"];
  try {
    for (const id of [a,b]) await startProject(id, "Build a list", () => {}, {tokenBudget: 1});
    await until(() => [a,b].every(id => getRunStatus(id)?.waitingForInput));
    const events = recentEvents(b);
    assert.equal(events.filter(e => e.type === "human_input_needed").length, 1);
    store.getState().setProject(b, "Build a list");
    events.forEach(store.getState().processEvent);
    assert.equal(store.getState().status, "waiting_input");
    assert.equal(store.getState().tokenUsage.totalInput, 12);
    assert.equal(store.getState().tokenBudget, 1);
    assert.equal(provideHumanInput(b, {}), false);
    assert.equal(provideHumanInput(b, {answers: "Green"}), true);
    await until(() => recentEvents(b).find(e => e.type === "token_update")?.usage?.totalInput === 24 && getRunStatus(b)?.waitingForInput);
    const graph = buildGraph({ checkpointer: await createCheckpointer() });
    const read = id => graph.getState({configurable:{thread_id:id}});
    assert.equal((await read(a)).values.pmConversation.length, 1);
    assert.equal((await read(b)).values.pmConversation[1].answers, "Green");
    assert.ok(cancelProject(b));
    await until(() => !getRunStatus(b));
    assert.equal(recentEvents(b).at(-1).type, "run_cancelled");
    assert.ok(!recentEvents(b).some(e => e.type === "human_input_needed"));
    await resumeProject(b, () => {});
    await until(() => getRunStatus(b)?.waitingForInput);
    assert.equal(recentEvents(b).find(e => e.type === "token_update").usage.totalInput, 24);
  } finally {
    cancelProject(a);
    cancelProject(b);
    await until(() => !getRunStatus(a) && !getRunStatus(b));
  }
});

test("budget failure is never reported as completion", async () => {
  const id = "project-cc";
  await startProject(id, "List", () => {}, {tokenBudget: 0});
  await until(() => !getRunStatus(id));
  const last = recentEvents(id).at(-1);
  assert.equal(last.type, "error");
  assert.match(last.message, /TOKEN_BUDGET_EXCEEDED/);
});

test("sandbox files stay inside project and exclude credentials and symlinks", () => {
  const root = mkdtempSync(join(tmpdir(), "devstudio-"));
  try {
    symlinkSync(tmpdir(), join(root, "link"));
    for (const file of ["../file", "/tmp/file", ".git/config", "backend/.env", "link/file", "node_modules/file"]) {
      assert.throws(() => resolveSandboxFile(root, file), /Invalid sandbox path/);
    }
    assert.equal(resolveSandboxFile(root, "src/index.js"), join(root, "src/index.js"));
  } finally {
    rmSync(root, {recursive:true});
  }
});
