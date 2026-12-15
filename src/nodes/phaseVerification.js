import { getFileList } from "../utils/sandboxManager.js";
import { assembleBackendEntry, assembleFrontendEntry } from "./assembleEntryPoints.js";

export function phaseVerificationNode(state) {
  console.log("\n[Phase Verification] Checking phase integrity...\n");

  const { currentTask, sandboxId, fileRegistry, blueprint } = state;
  const phase = currentTask?.phase;

  if (!phase) {
    console.log("   No phase info");
    return { taskStatuses: {} };
  }

  const errors = [];
  const outputs = [];

  // Check: all files from this phase exist
  const phaseTasks = phase.tasks || [];
  const allFiles = sandboxId ? getFileList(sandboxId) : [];

  for (const task of phaseTasks) {
    if (state.taskStatuses[task.taskId] === "skipped") continue;
    for (const filePath of (task.filesToCreate || [])) {
      if (allFiles.includes(filePath)) {
        outputs.push(`+ ${filePath} exists`);
      } else {
        errors.push(`Missing: ${filePath} (from task ${task.taskId})`);
      }
    }
  }

  assembleBackendEntry(sandboxId, fileRegistry || [], blueprint);
  assembleFrontendEntry(sandboxId, fileRegistry || [], blueprint);
  if (errors.length) throw new Error(errors.join("\n"));

  console.log(`   Phase ${phase.phaseNumber} (${phase.phaseName}) verified`);
  outputs.forEach(o => console.log(`   ${o}`));
  return { taskStatuses: { [`phase-${phase.phaseNumber}-verified`]: "done" } };
}
