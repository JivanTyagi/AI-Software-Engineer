import { buildGraph, createCheckpointer } from "../../src/config/graph.js";
import { inputBridges } from "../../src/utils/inputBridges.js";
import { getSandboxInfo, reconnectSandbox } from "../../src/utils/sandboxManager.js";

const activeRuns = new Map();
const recent = new Map();

class InputBridge {
  constructor(emit) {
    this.emit = emit;
  }

  waitForInput(type, payload) {
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject, type, payload };
      this.emit({ type: "human_input_needed", inputType: type, ...payload });
    });
  }

  get isPending() { return !!this.pending; }
  get pendingType() { return this.pending?.type; }

  provideInput(data) {
    this.pending.resolve(data);
    this.pending = null;
    this.emit({ type: "input_received" });
  }

  cancel() {
    this.pending?.reject(new DOMException("Cancelled", "AbortError"));
    this.pending = null;
  }
}

export function recentEvents(id) {
  return [...(recent.get(id)?.values() || [])].sort((a,b) => a.timestamp - b.timestamp);
}

export function resumeProject(id, emit) {
  return startProject(id, null, emit);
}

export async function startProject(projectId, requirement, broadcast, { tokenBudget } = {}) {
  if (activeRuns.has(projectId)) throw new Error("Project already active");
  const events = new Map();
  const emit = event => {
    const message = { timestamp: Date.now(), ...event };
    if (["input_received", "error", "run_complete", "run_cancelled"].includes(event.type)) {
      events.delete("human_input_needed");
    }
    const key = event.node || event.type;
    events.delete(key);
    events.set(key, message);
    broadcast(message);
  };
  const inputBridge = new InputBridge(emit);
  const abortController = new AbortController();
  const run = { threadId: projectId, inputBridge, abortController, status: "running", startedAt: Date.now() };
  activeRuns.set(projectId, run);
  const config = { configurable: { thread_id: projectId }, recursionLimit: 500, signal: abortController.signal };
  const cleanup = () => {
    activeRuns.delete(projectId);
    inputBridges.delete(projectId);
  };

  try {
    const graph = buildGraph({ checkpointer: await createCheckpointer() });
    let input = { userRequirement: requirement, tokenBudget };
    let state = {};
    if (!requirement) {
      const saved = await graph.getState(config);
      if (!saved?.next?.length) throw new Error("No resumable checkpoint found");
      state = saved.values;
      if (state.sandboxId && !getSandboxInfo(state.sandboxId) && !await reconnectSandbox(state.sandboxId)) {
        throw new Error("Could not reconnect project sandbox");
      }
      input = null;
    }
    inputBridges.set(projectId, inputBridge);
    recent.delete(projectId);
    recent.set(projectId, events);
    if (recent.size > 20) recent.delete(recent.keys().next().value);
    emit({ type: "run_started", projectId, tokenBudget: state.tokenBudget ?? tokenBudget });
    if (!input) emitDerived(state, emit);
    execute(graph, config, input, state, emit).finally(cleanup);
    return { projectId, threadId: projectId };
  } catch (error) {
    cleanup();
    throw error;
  }
}

async function execute(graph, config, input, saved, emit) {
  const projectId = config.configurable.thread_id;
  let usage = saved.tokenUsage || { calls: [], totalInput: 0, totalOutput: 0, estimatedCost: 0 };
  let blueprint = saved.blueprint || {};
  let statuses = saved.taskStatuses || {};
  try {
    const stream = await graph.stream(input, { ...config, streamMode: "updates" });
    for await (const event of stream) {
      config.signal.throwIfAborted();
      for (const [node, update] of Object.entries(event)) {
        if (!update) continue;
        const data = { ...update };
        if (data.blueprint) data.blueprint = blueprint = { ...blueprint, ...data.blueprint };
        if (data.taskStatuses) data.taskStatuses = statuses = { ...statuses, ...data.taskStatuses };
        if (data.tokenUsage) {
          const delta = data.tokenUsage;
          usage = {
            calls: [...usage.calls, ...(delta.newCalls || [])],
            totalInput: usage.totalInput + (delta.addedInput || 0),
            totalOutput: usage.totalOutput + (delta.addedOutput || 0),
            estimatedCost: usage.estimatedCost + (delta.addedCost || 0),
          };
          data.tokenUsage = usage;
        }
        emit({ type: "node_complete", node });
        emitDerived(data, emit);
      }
    }
    const final = await graph.getState(config);
    config.signal.throwIfAborted();
    emit({ type: "run_complete", projectId, finalState: _sanitizeForTransport(final.values) });
  } catch (error) {
    if (config.signal.aborted) emit({ type: "run_cancelled", projectId });
    else emit({ type: "error", message: error.message, recoverable: !error.message.includes("TOKEN_BUDGET_EXCEEDED") });
  }
}

function emitDerived(output, emit) {
  if (output.clarifiedSpec) {
    emit({
      type: "spec_ready",
      spec: output.clarifiedSpec,
      timestamp: Date.now(),
    });
  }

  // Blueprint update
  if (output.blueprint) {
    emit({
      type: "blueprint_update",
      blueprint: output.blueprint,
      timestamp: Date.now(),
    });
  }

  // Validation result
  if (output.blueprintValidation) {
    emit({
      type: "validation_result",
      validation: output.blueprintValidation,
      timestamp: Date.now(),
    });
  }

  // Task queue ready
  if (output.taskQueue?.phases?.length) {
    emit({
      type: "taskqueue_ready",
      taskQueue: output.taskQueue,
      timestamp: Date.now(),
    });
  }

  // Sandbox created
  if (output.sandboxId) {
    emit({
      type: "sandbox_created",
      sandboxId: output.sandboxId,
      healthy: output.sandboxHealthy,
      timestamp: Date.now(),
    });
  }

  // Task progress
  if (output.currentTask) {
    emit({
      type: "task_started",
      task: output.currentTask,
      timestamp: Date.now(),
    });
  }

  if (output.taskStatuses) {
    emit({
      type: "task_progress",
      statuses: output.taskStatuses,
      timestamp: Date.now(),
    });
  }

  // Coder output
  if (output.coderOutput) {
    emit({
      type: "code_written",
      files: output.coderOutput,
      timestamp: Date.now(),
    });
  }

  // Review result
  if (output.reviewResult?.verdict) {
    emit({
      type: "review_result",
      review: output.reviewResult,
      timestamp: Date.now(),
    });
  }

  // Execution result
  if (output.executionResult?.result) {
    emit({
      type: "execution_result",
      execution: output.executionResult,
      timestamp: Date.now(),
    });
  }

  // Token update
  if (output.tokenUsage) {
    emit({
      type: "token_update",
      usage: output.tokenUsage,
      timestamp: Date.now(),
    });
  }

  // Phase change
  if (output.currentPhase) {
    emit({
      type: "phase_change",
      phase: output.currentPhase,
      timestamp: Date.now(),
    });
  }

  // Human escalation needed
  if (output.sandboxHealthy) emit({ type: "sandbox_healthy" });
}

function _sanitizeForTransport(obj) {
  try {
    return JSON.parse(JSON.stringify(obj, (key, value) => {
      // Skip very large strings (e.g., full file contents)
      if (typeof value === "string" && value.length > 5000) {
        return value.substring(0, 500) + `... [truncated, ${value.length} chars]`;
      }
      return value;
    }));
  } catch {
    return { error: "Could not serialize state" };
  }
}

/**
 * Provide human input to a waiting node
 */
export function provideHumanInput(projectId, data) {
  const bridge = inputBridges.get(projectId);
  if (bridge?.isPending) {
    if (bridge.pendingType === "pm_clarification" && (typeof data?.answers !== "string" || !data.answers.trim())) return false;
    if (bridge.pendingType === "escalation" && !["skip", "simplify", "guide"].includes(data?.choice)) return false;
    bridge.provideInput(data);
    return true;
  }
  return false;
}

/**
 * Cancel a running project
 */
export function cancelProject(projectId) {
  const run = activeRuns.get(projectId);
  if (run) {
    run.abortController.abort();
    run.inputBridge.cancel();
    run.status = "cancelled";
    return true;
  }
  return false;
}

/**
 * Get status of a running project
 */
export function getRunStatus(projectId) {
  const run = activeRuns.get(projectId);
  if (!run) return null;
  return {
    projectId,
    threadId: run.threadId,
    status: run.status,
    startedAt: run.startedAt,
    waitingForInput: run.inputBridge.isPending,
    inputType: run.inputBridge.pendingType,
  };
}

/**
 * Get all active runs
 */
export function getActiveRuns() {
  const runs = [];
  for (const [id, run] of activeRuns) {
    runs.push({
      projectId: id,
      status: run.status,
      startedAt: run.startedAt,
      waitingForInput: run.inputBridge.isPending,
    });
  }
  return runs;
}
