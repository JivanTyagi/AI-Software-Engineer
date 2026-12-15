import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { listSources, withSourceCopy } from "../server/services/sourceExport.js";
import { execFileSync } from "node:child_process";
import { git, sourceTree, sourceZip } from "../server/services/exportGit.js";
import { githubTarget, pushInitialCommit } from "../server/services/publishSource.js";

const id = "sandbox-1234567890123";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "export test "));
  process.env.SANDBOX_DIR = root;
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, id);
  for (const name of ["frontend/package.json", "backend/package.json", "init.sql", "docker-compose.yml",
    ".git/config", ".github/workflows/run.yml", "frontend/node_modules/lib/index.js", "backend/.env",
    ".env.local", "backend/.dockerignore", "private.pem", "db.sqlite", "frontend/dist/app.js"]) {
    const dest = path.join(dir, name);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, "{}");
  }
  return dir;
}

test("source copy includes the app and schema without credentials, history, CI or dependencies", async t => {
  const dir = await fixture(t);
  await symlink(path.join(dir, "backend/.env"), path.join(dir, "linked.js"));
  await symlink(dir, path.join(process.env.SANDBOX_DIR, "sandbox-1234567890124"));
  const projects = await listSources();
  assert.deepEqual(projects.map(p => p.id), [id]);
  assert.match(projects[0].editor, /^vscode:\/\/file\/.*export%20test/);
  await assert.rejects(withSourceCopy("../" + id, () => {}), /not found/);
  let staged;
  await withSourceCopy(id, async folder => {
    staged = folder;
    const names = await readdir(folder, { recursive: true });
    assert.deepEqual(names.sort(), [".gitignore", "DEVSTUDIO-SETUP.md", "backend", "backend/.dockerignore",
      "backend/package.json", "docker-compose.yml", "frontend", "frontend/package.json", "init.sql"].sort());
  });
  await assert.rejects(readdir(staged), { code: "ENOENT" });
  assert.equal(await readFile(path.join(dir, "backend/.env"), "utf8"), "{}");
});

test("embedded credentials block export", async t => {
  const dir = await fixture(t);
  await writeFile(path.join(dir, "config.js"), "github_pat_" + "x".repeat(45));
  await assert.rejects(withSourceCopy(id, () => {}), /Possible credential/);
});

test("ZIP contains uncommitted source, Compose and a fresh setup guide", async t => {
  const dir = await fixture(t);
  await writeFile(path.join(dir, "backend/index.js"), "export default 42;");
  const zip = await sourceZip(id);
  const target = path.join(process.env.SANDBOX_DIR, "source.zip");
  await writeFile(target, zip);
  const names = execFileSync("unzip", ["-Z1", target], { encoding: "utf8" });
  assert.match(names, /backend\/index.js/);
  assert.match(names, /docker-compose.yml/);
  assert.match(names, /DEVSTUDIO-SETUP.md/);
  assert.doesNotMatch(names, /\.env|node_modules|\.git\/|private.pem/);
});

test("publish only accepts GitHub owner/repository or HTTPS URLs", () => {
  for (const input of ["demo/task-app", "https://github.com/demo/task-app.git"]) {
    assert.equal(githubTarget(input), "https://github.com/demo/task-app");
  }
  for (const input of ["", null, "../dir", "user/..", "https://github.com.evil/user/app",
    "https://token@github.com/user/app", "git@github.com:user/app", "demo/repo --force", "demo/repo?x"]) {
    assert.throws(() => githubTarget(input), /Enter owner/);
  }
});

test("publish creates a single clean main commit and rejects a populated destination", async t => {
  const dir = await fixture(t);
  const remote = path.join(process.env.SANDBOX_DIR, "remote.git");
  await git(dir, ["init", "--bare", remote]);
  const push = () => sourceTree(id, async staging => {
    await git(staging, ["config", "user.name", "Test"]);
    await git(staging, ["config", "user.email", "test@example.invalid"]);
    return pushInitialCommit(staging, remote);
  });
  const commit = await push();
  assert.equal((await git(remote, ["rev-parse", "main"])).trim(), commit);
  assert.equal((await git(remote, ["rev-list", "--count", "main"])).trim(), "1");
  const files = await git(remote, ["ls-tree", "-r", "--name-only", "main"]);
  assert.match(files, /init.sql/);
  assert.doesNotMatch(files, /\.env|node_modules|\.github|private.pem/);
  await assert.rejects(push(), error => error.status === 409);
  assert.equal((await git(remote, ["rev-parse", "main"])).trim(), commit);
});

test("ZIP and publishing honor custom ignore rules and retain migration scripts", async t => {
  const dir = await fixture(t);
  await writeFile(path.join(dir, ".gitignore"), "local-settings.json\n");
  await writeFile(path.join(dir, "local-settings.json"), "{}");
  await writeFile(path.join(dir, "backend/migration.sql"), "SELECT 1;");
  await writeFile(path.join(dir, "DEVSTUDIO-SETUP.md"), "Prior snapshot");
  const staged = await sourceTree(id, cwd => git(cwd, ["ls-files"]));
  assert.doesNotMatch(staged, /local-settings/);
  assert.match(staged, /backend\/migration.sql/);
  assert.match(staged, /DEVSTUDIO-SETUP.md/);
  assert.equal(await readFile(path.join(dir, "DEVSTUDIO-SETUP.md"), "utf8"), "Prior snapshot");
});

test("copy is removed on failure and the original workspace stays intact", async t => {
  const dir = await fixture(t);
  let temporary;
  await assert.rejects(withSourceCopy(id, async cwd => {
    temporary = cwd;
    throw new Error("Aborted");
  }), /Aborted/);
  await assert.rejects(readdir(temporary), { code: "ENOENT" });
  assert.equal(await readFile(path.join(dir, ".git/config"), "utf8"), "{}");
});
