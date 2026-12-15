import { useEffect, useState } from "react";
import { downloadSource, listExports, publishSource } from "../lib/api";

export default function ProjectExport({ sandboxId }) {
  const [projects, setProjects] = useState(null);
  const [selected, setSelected] = useState(sandboxId || "");
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    listExports().then(({ projects }) => {
      if (!current) return;
      setProjects(projects);
      setSelected(sandboxId || projects[0]?.id || "");
    }).catch(() => {
      if (current) setError("Could not load saved projects. Check the local server.");
    });
    return () => { current = false; };
  }, [sandboxId]);

  if (error) return <p role="alert">{error}</p>;
  if (!projects || (!sandboxId && !projects.length)) return null;
  const project = projects.find(p => p.id === selected);
  if (!project) return <p role="status">Project files are unavailable on this computer.</p>;

  return (
    <section className="source-export" aria-label="Export project">
      <div className="export-heading">
        <span className="input-label">{sandboxId ? "EXPORT PROJECT" : "SAVED PROJECTS"}</span>
        <span>{new Date(project.updated).toLocaleDateString()}</span>
      </div>
      {!sandboxId && (
        <select aria-label="Saved project" value={selected} onChange={e => setSelected(e.target.value)}>
          {projects.map(p => <option key={p.id} value={p.id}>{p.id}</option>)}
        </select>
      )}
      <ExportActions key={project.id} project={project} />
    </section>
  );
}

function ExportActions({ project }) {
  const [showGit, setShowGit] = useState(false);
  const [repository, setRepository] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [published, setPublished] = useState(null);

  async function run(action) {
    if (busy) return;
    setError("");
    setBusy(action);
    try {
      if (action === "zip") await downloadSource(project.id);
      else setPublished(await publishSource(project.id, repository.trim()));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <div className="export-actions">
        <button className="btn btn-accent" disabled={!!busy} onClick={() => run("zip")}>
          {busy === "zip" ? "Preparing…" : "Download ZIP"}
        </button>
        <a className="btn" href={project.editor} title="Opens the original sandbox on this computer">Open in VS Code</a>
        <button className="btn" aria-expanded={showGit} disabled={!!busy}
          onClick={() => { setShowGit(!showGit); setError(""); }}>GitHub</button>
      </div>
      <p>ZIP and GitHub include source and database setup files. Local secrets and database volumes stay on this computer.</p>
      {showGit && !published && (
        <form onSubmit={e => { e.preventDefault(); run("github"); }}>
          <label>Empty GitHub repository
            <input required value={repository} onChange={e => setRepository(e.target.value)}
              disabled={!!busy} autoComplete="off" placeholder="owner/repository" />
          </label>
          <p><a href="https://github.com/new" target="_blank" rel="noreferrer">Create an empty repository</a> without a README. Review the ZIP for sensitive content first. This pushes one commit to main using your local Git account.</p>
          <button className="btn btn-accent" disabled={!!busy || !repository.trim()}>
            {busy === "github" ? "Pushing…" : "Push to GitHub"}
          </button>
        </form>
      )}
      {showGit && published && <p role="status">Published · <a href={published.url} target="_blank" rel="noreferrer">{published.url}</a></p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
