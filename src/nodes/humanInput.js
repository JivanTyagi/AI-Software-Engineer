import * as readline from "readline";
import { inputBridges } from "../utils/inputBridges.js";

function askUserCLI(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/**
 * Try to get the InputBridge (server mode).
 * Returns null if we're in CLI mode.
 */
export async function humanInputNode(state, config) {
  const questions = state.pmQuestions;

  if (!questions || questions.length === 0) {
    console.log("  No questions to answer. Moving on...");
    return {};
  }

  // ─── Check if we're in server mode ─────────────────────
  const bridge = inputBridges.get(config?.configurable?.thread_id);

  let answer;

  if (bridge) {
    // SERVER MODE: pause the graph and wait for WebSocket response
    console.log("  [humanInput] Waiting for user response via dashboard...");
    const response = await bridge.waitForInput("pm_clarification", { questions });
    answer = response?.answers || response?.data?.answers || JSON.stringify(response);
    console.log("  [humanInput] Got response from dashboard");
  } else {
    // CLI MODE: original readline behavior
    console.log("\n" + "═".repeat(60));
    console.log("  YOUR INPUT NEEDED");
    console.log("═".repeat(60));
    console.log("\n  Please answer the PM Agent's questions.\n");

    questions.forEach((q, i) => {
      console.log(`  ${i + 1}. ${q}`);
    });

    console.log("");
    answer = await askUserCLI("  Your answers: ");
    console.log("\n  Got it! Sending your answers to the PM Agent...\n");
  }

  return {
    pmConversation: [
      { role: "user", answers: answer },
    ],
    pmStatus: "idle",
  };
}
