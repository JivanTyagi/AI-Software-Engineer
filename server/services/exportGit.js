import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { withSourceCopy } from "./sourceExport.js";

const run = promisify(execFile);

export async function git(cwd, args, options = {}) {
  const { stdout } = await run("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd, timeout: 60000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" },
    ...options,
  });
  return stdout;
}

export async function sourceTree(id, action) {
  return withSourceCopy(id, async dir => {
    await git(dir, ["init", "--quiet", "--initial-branch=main"]);
    await git(dir, ["add", "--force", "--all", "--", "."]);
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
