import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { withSourceCopy } from "./sourceExport.js";

const run = promisify(execFile);

export async function git(cwd, args, options = {}) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
    "GIT_COMMON_DIR", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GEMINI_API_KEY", "REDIS_URL"]) {
    delete env[key];
  }
  const { stdout } = await run("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd, timeout: 60000,
    env,
    ...options,
  });
  return stdout;
}

export async function sourceTree(id, action) {
  return withSourceCopy(id, async dir => {
    await git(dir, ["init", "--quiet", "--initial-branch=main"]);
    // Respect the project's own ignore rules, independent of global developer ignores.
    await git(dir, ["-c", "core.excludesFile=/dev/null", "add", "--all", "--", "."]);
    await git(dir, ["add", "--force", "--", ".gitignore", "DEVSTUDIO-SETUP.md"]);
    return action(dir);
  });
}

export function sourceZip(id) {
  return sourceTree(id, async dir => {
    const tree = (await git(dir, ["write-tree"])).trim();
    return git(dir, ["archive", "--format=zip", "--prefix=" + id + "/", tree], {
      encoding: "buffer", maxBuffer: 55 * 1024 * 1024,
    });
  });
}
