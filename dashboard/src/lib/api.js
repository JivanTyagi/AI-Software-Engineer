const BASE_URL = "/api";

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }

  return data;
}

/** Start a new project */
export async function createProject(requirement, tokenBudget) {
  return request("/projects", {
    method: "POST",
    body: JSON.stringify({ requirement, tokenBudget }),
  });
}

/** List active projects */
export async function listProjects() {
  return request("/projects");
}

/** Get project details + state */
export async function getProject(projectId) {
  return request(`/projects/${projectId}`);
}

/** Resume a checkpointed project */
export async function resumeProject(projectId) {
  return request(`/projects/${projectId}/resume`, { method: "POST" });
}

/** Cancel a running project */
export async function cancelProject(projectId) {
  return request(`/projects/${projectId}/cancel`, { method: "POST" });
}

/** Get sandbox info */
export async function getSandbox(projectId) {
  return request(`/projects/${projectId}/sandbox`);
}

/** Read a file from the sandbox */
export async function readFile(projectId, filePath) {
  return request(`/projects/${projectId}/files/${filePath}`);
}

/** Health check */
export async function healthCheck() {
  return request("/health");
}

export const listExports = () => request("/exports");

export async function downloadSource(id) {
  const response = await fetch(`${BASE_URL}/exports/${encodeURIComponent(id)}/source.zip`);
  if (!response.ok) throw new Error((await response.json()).error || "Could not download source.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = id + ".zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function publishSource(id, repository) {
  return request(`/exports/${encodeURIComponent(id)}/github`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-DevStudio-Action": "publish" },
    body: JSON.stringify({ repository }),
  });
}
