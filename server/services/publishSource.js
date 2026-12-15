import { ExportError } from "./sourceExport.js";
import { git, sourceTree } from "./exportGit.js";

export function githubTarget(value) {
  const match = typeof value === "string" && value.trim().match(
    /^(?:https:\/\/github\.com\/)?([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,104})\/?$/i
  );
  const repo = match && match[2].replace(/\.git$/i, "");
  if (!repo || repo.length > 100 || /^\.+$/.test(repo) || /\.git$/i.test(repo)) {
    throw new ExportError("Enter owner/repository or an HTTPS GitHub repository URL.");
  }
  return "https://github.com/" + match[1] + "/" + repo;
}

// Only the server constructs the remote. Never accept a transport or Git options from the client.
export async function pushInitialCommit(dir, remote) {
  let refs;
  try {
    refs = await git(dir, ["ls-remote", "--refs", remote]);
  } catch {
    throw new ExportError("Cannot read the repository. Check the URL and sign in to GitHub with Git on this computer.", 422);
  }
  if (refs.trim()) throw new ExportError("This repository already contains work. Choose an empty repository.", 409);

  try {
    await git(dir, ["commit", "--quiet", "--no-gpg-sign", "-m", "Import generated application from DevStudio"]);
  } catch {
    throw new ExportError("Cannot create the export commit. Configure your Git user.name and user.email.", 422);
  }
  try {
    await git(dir, ["push", remote, "HEAD:refs/heads/main"]);
  } catch {
    throw new ExportError("GitHub push failed. Check write access, local Git authentication and branch rules.", 422);
  }
  return (await git(dir, ["rev-parse", "HEAD"])).trim();
}

const publishing = new Set();

export async function publishSource(id, repository) {
  const url = githubTarget(repository);
  if (publishing.has(id)) throw new ExportError("This project is already being published.", 409);
  publishing.add(id);
  try {
    const commit = await sourceTree(id, dir => pushInitialCommit(dir, url + ".git"));
    return { url, commit };
  } finally {
    publishing.delete(id);
  }
}
