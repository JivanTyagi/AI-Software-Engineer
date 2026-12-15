import { StateGraph, START, END, MemorySaver } from "@langchain/langgraph";
import { AgentState } from "../config/state.js";

import { pmAgentNode } from "../agents/pmAgent.js";
import { humanInputNode } from "../nodes/humanInput.js";

import {
  architectStep1Node, architectStep2Node, architectStep3Node,
  architectStep4Node, architectStep5Node,
} from "../agents/architectAgent.js";
import { blueprintValidatorNode, blueprintValidatorRouter } from "../agents/blueprintValidator.js";

import { plannerAgentNode } from "../agents/plannerAgent.js";
import { setupSandboxNode } from "../nodes/setupSandbox.js";
import { sandboxHealthCheckNode } from "../nodes/sandboxHealthCheck.js";

import { selectNextTaskNode, selectNextTaskRouter } from "../nodes/selectNextTask.js";
import { contextBuilderNode } from "../nodes/contextBuilder.js";
import { coderAgentNode } from "../agents/coderAgent.js";
import { updateRegistryNode } from "../nodes/updateRegistry.js";
import { reviewerAgentNode, reviewerRouter } from "../agents/reviewerAgent.js";
import { executorAgentNode, executorRouter } from "../agents/executorAgent.js";
import { snapshotManagerNode } from "../nodes/snapshotManager.js";
import { debuggerAgentNode, debuggerRouter } from "../agents/debuggerAgent.js";
import { simplifyTaskNode } from "../nodes/simplifyTask.js";
import { humanEscalationNode, humanEscalationRouter } from "../nodes/humanEscalation.js";
import { phaseVerificationNode } from "../nodes/phaseVerification.js";
import { patternExtractorNode } from "../nodes/patternExtractor.js";
import { stateCompactorNode } from "../nodes/stateCompactor.js";
import { presentToUserNode } from "../nodes/presentToUser.js";
import { deploymentVerifierNode } from "../nodes/deploymentVerifier.js";

export function buildGraph(options = {}) {
  const { checkpointer } = options;
  const graph = new StateGraph(AgentState);
  // Fail at the offending node so a checkpoint retry repeats that step.
  function addNode(name, node) {
    graph.addNode(name, async (state, config) => {
      config.signal?.throwIfAborted();
      const update = await node(state, config);
      if (update?.error) throw new Error(update.error);
      return update;
    });
  }

  // ─── ALL NODES ────────────────────────────────────────────

  addNode("pmAgent", pmAgentNode);
  addNode("humanInput", humanInputNode);

  addNode("architectStep1", architectStep1Node);
  addNode("architectStep2", architectStep2Node);
  addNode("architectStep3", architectStep3Node);
  addNode("architectStep4", architectStep4Node);
  addNode("architectStep5", architectStep5Node);
  addNode("blueprintValidator", blueprintValidatorNode);

  addNode("plannerAgent", plannerAgentNode);
  addNode("setupSandbox", setupSandboxNode);
  addNode("sandboxHealthCheck", sandboxHealthCheckNode);

  addNode("selectNextTask", selectNextTaskNode);
  addNode("contextBuilder", contextBuilderNode);
  addNode("coderAgent", coderAgentNode);
  addNode("updateRegistry", updateRegistryNode);
  addNode("reviewerAgent", reviewerAgentNode);
  addNode("executorAgent", executorAgentNode);
  addNode("snapshotManager", snapshotManagerNode);
  addNode("debuggerAgent", debuggerAgentNode);
  addNode("simplifyTask", simplifyTaskNode);
  addNode("humanEscalation", humanEscalationNode);
  addNode("phaseVerification", phaseVerificationNode);
  addNode("patternExtractor", patternExtractorNode);
  addNode("stateCompactor", stateCompactorNode);
  addNode("presentToUser", presentToUserNode);
  addNode("deploymentVerifier", deploymentVerifierNode);

  // ─── EDGES: Phase 1 — PM Agent ────────────────────────────

  graph.addEdge(START, "pmAgent");

  graph.addConditionalEdges("pmAgent", (state) => {
    if (state.pmStatus === "needs_clarification") return "humanInput";
    if (state.pmStatus === "spec_ready") return "architectStep1";
    return END;
  });

  graph.addEdge("humanInput", "pmAgent");

  // ─── EDGES: Phase 2 — Architect ───────────────────────────

  graph.addEdge("architectStep1", "architectStep2");
  graph.addEdge("architectStep2", "architectStep3");
  graph.addEdge("architectStep3", "architectStep4");
  graph.addEdge("architectStep4", "architectStep5");
  graph.addEdge("architectStep5", "blueprintValidator");

  graph.addConditionalEdges("blueprintValidator", blueprintValidatorRouter, {
    __end__: "plannerAgent",
    architectStep2: "architectStep2",
    architectStep3: "architectStep3",
    architectStep4: "architectStep4",
  });

  // ─── EDGES: Phase 3 — Planner + Sandbox ───────────────────

  graph.addEdge("plannerAgent", "setupSandbox");
  graph.addEdge("setupSandbox", "sandboxHealthCheck");

  graph.addEdge("sandboxHealthCheck", "selectNextTask");

  // ─── EDGES: Phase 4 — Dev Loop ────────────────────────────

  // Task selection → routes to contextBuilder, phaseVerification, or deploymentVerifier
  graph.addConditionalEdges("selectNextTask", selectNextTaskRouter, {
    contextBuilder: "contextBuilder",
    phaseVerification: "phaseVerification",
    presentToUser: "deploymentVerifier",  // All done → verify deployment first
  });

  // Build context → code → index → review
  graph.addEdge("contextBuilder", "coderAgent");
  graph.addEdge("coderAgent", "updateRegistry");
  graph.addEdge("updateRegistry", "reviewerAgent");

  // Review → approved/rejected/simplify
  // CRITICAL FIX: rejected goes to contextBuilder (not coderAgent directly)
  // so the coder gets refreshed dependency context on retry
  graph.addConditionalEdges("reviewerAgent", reviewerRouter, {
    executorAgent: "executorAgent",
    contextBuilder: "contextBuilder",
    simplifyTask: "simplifyTask",
  });

  // Execute → pass/fail
  graph.addConditionalEdges("executorAgent", executorRouter, {
    snapshotManager: "snapshotManager",
    debuggerAgent: "debuggerAgent",
  });

  // Snapshot → back to task selection
  graph.addEdge("snapshotManager", "selectNextTask");

  // Debug → fix/escalate (fix goes through contextBuilder for fresh context)
  graph.addConditionalEdges("debuggerAgent", debuggerRouter, {
    contextBuilder: "contextBuilder",
    humanEscalation: "humanEscalation",
  });

  // Human escalation → skip/guide/simplify (guide goes through contextBuilder)
  graph.addConditionalEdges("humanEscalation", humanEscalationRouter, {
    selectNextTask: "selectNextTask",
    contextBuilder: "contextBuilder",
    simplifyTask: "simplifyTask",
  });

  // Simplify → back to task selection
  graph.addEdge("simplifyTask", "selectNextTask");

  // Phase verification → pattern extraction → compaction → next task
  graph.addEdge("phaseVerification", "patternExtractor");

  graph.addEdge("patternExtractor", "stateCompactor");
  graph.addEdge("stateCompactor", "selectNextTask");

  // Present to user → END
  graph.addEdge("presentToUser", END);

  graph.addEdge("deploymentVerifier", "presentToUser");

  // ─── COMPILE ──────────────────────────────────────────────

  const saver = checkpointer || new MemorySaver();
  const compiled = graph.compile({ checkpointer: saver });

  return compiled;
}

let checkpointerPromise;
export function createCheckpointer() {
  return checkpointerPromise ??= connectCheckpointer();
}

async function connectCheckpointer() {
  const redisUrl = process.env.REDIS_URL;

  if (redisUrl) {
    // Auto-start Redis container if not running
    const { ensureRedis } = await import("../utils/redisDocker.js");
    const redisReady = ensureRedis(redisUrl);

    if (redisReady) {
      try {
        const { RedisSaver } = await import("@langchain/langgraph-checkpoint-redis");
        const saver = await RedisSaver.fromUrl(redisUrl);
        console.log("✅ Redis checkpointer connected");
        return saver;
      } catch (error) {
        console.warn(`⚠️ Redis connection failed: ${error.message}`);
        console.warn("   Falling back to in-memory checkpointer");
      }
    } else {
      console.warn("⚠️ Redis not available. Using in-memory checkpointer.");
    }
  } else {
    console.log("ℹ️  No REDIS_URL in .env. Using in-memory checkpointer.");
    console.log("   Add REDIS_URL=redis://localhost:6379 to .env for persistence.");
  }

  return new MemorySaver();
}
