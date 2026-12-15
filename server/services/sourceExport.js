import { constants } from "node:fs";
import { lstat, mkdtemp, mkdir, open, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export class ExportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const validId = /^sandbox-(?:[0-9]{10,16}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
const root = () => path.resolve(process.env.SANDBOX_DIR || "sandboxes");
const skip = new Set(["node_modules", "dist", "build", "coverage", "logs", "uploads", "data", "backups", "tmp", "secrets", "__pycache__"]);
const safeDotfiles = new Set([".gitignore", ".dockerignore", ".editorconfig"]);
const privateName = /(?:^|[._-])(?:env|credentials?|secrets?|id_rsa|id_ed25519|service[-_]?account|dump|backup)(?:[._-]|$)|\.(?:log|pem|key|pfx|p12|crt|db|sqlite\d*|dump|bak|zip|gz|tar|tgz|bson|sqlitedb|code-workspace)$/i;
const secret = /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|AIza[\w-]{35}|gh[pousr]_[\w]{36,}|github_pat_[\w]{40,}|https?:\/\/[^/\s]+:[^/\s]+@/;

async function stat(file) {
  try { return await lstat(file); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function projectFolder(id) {
  const missing = new ExportError("Generated project not found on disk.", 404);
  if (!validId.test(id)) throw missing;
  const folder = path.join(root(), id);
  if (!(await stat(folder))?.isDirectory()) throw missing;
  for (const part of ["backend", "frontend"]) {
    if (!(await stat(path.join(folder, part)))?.isDirectory() ||
        !(await stat(path.join(folder, part, "package.json")))?.isFile()) throw missing;
  }
  return folder;
}

export async function listSources() {
  if (!(await stat(root()))?.isDirectory()) return [];
  const projects = [];
  for (const id of await readdir(root())) {
    if (!validId.test(id)) continue;
    try {
      const folder = await projectFolder(id);
      const updated = (await stat(folder)).mtimeMs;
      projects.push({ id, updated, editor: "vscode://file" + pathToFileURL(folder).pathname });
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  return projects.sort((a, b) => b.updated - a.updated);
}

const instructions = `# Local setup

This snapshot includes generated source and database setup files where available.
It excludes installed packages, live database volumes and local environment files.
Review generated code and configuration before running it or sharing it.

For a generated Docker Compose app, start Docker and run from this directory:

    node -e "require('node:fs').writeFileSync('backend/.env','JWT_SECRET='+require('node:crypto').randomBytes(32).toString('hex')+'\\n',{flag:'wx',mode:0o600})"
    docker compose up -d --build

The first command creates a new signing secret. Skip it if backend/.env already exists.
Open http://127.0.0.1:15173 and stop with docker compose down.
If Compose files are missing, finish the deployment step in DevStudio first.
`;

// Work on a disposable copy. Never commit, reset or push the sandbox repository.
export async function withSourceCopy(id, useCopy) {
  const folder = await projectFolder(id);
  const staging = await mkdtemp(path.join(tmpdir(), "devstudio-export-"));
  let bytes = 0;
  let files = 0;

  async function copy(dir, depth) {
    if (depth > 32) throw new ExportError("Project folders are too deeply nested.", 413);
    for (const entry of await readdir(path.join(folder, dir), { withFileTypes: true })) {
      const name = entry.name;
      if ((dir === "" && name === "DEVSTUDIO-SETUP.md") ||
          (name.startsWith(".") && !safeDotfiles.has(name)) || skip.has(name.toLowerCase()) ||
          privateName.test(name) || entry.isSymbolicLink()) continue;
      const relative = path.join(dir, name);
      if (entry.isDirectory()) {
        await mkdir(path.join(staging, relative));
        await copy(relative, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const handle = await open(path.join(folder, relative), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.nlink !== 1) continue;
        bytes += info.size;
        if (++files > 5000 || bytes > 50 * 1024 * 1024) {
          throw new ExportError("Export exceeds 5,000 files or 50 MiB.", 413);
        }
        const data = await handle.readFile();
        if (secret.test(data.toString()) || (process.env.GEMINI_API_KEY && data.includes(process.env.GEMINI_API_KEY))) {
          throw new ExportError(`Possible credential in ${relative}. Remove it before exporting.`);
        }
        await writeFile(path.join(staging, relative), data, { flag: "wx", mode: info.mode & 0o777 });
      } finally {
        await handle.close();
      }
    }
  }

  try {
    await copy("", 0);
    await writeFile(path.join(staging, ".gitignore"), "\n.env\n.env.*\nnode_modules/\ndist/\n*.log\n", { flag: "a" });
    await writeFile(path.join(staging, "DEVSTUDIO-SETUP.md"), instructions, { flag: "wx" });
    return await useCopy(staging);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
