import ProjectExport from "./components/ProjectExport";
import { useState, useCallback, useEffect } from "react";
import useProjectStore from "./store/projectStore";
import useWebSocket from "./hooks/useWebSocket";
import { createProject, resumeProject, healthCheck } from "./lib/api";
import PipelineVisualizer from "./components/PipelineVisualizer";
import LogStream from "./components/LogStream";
import OutputPanel from "./components/OutputPanel";
import HumanInputPanel from "./components/HumanInputPanel";
import TokenBudgetBar from "./components/TokenBudgetBar";

export default function App() {
  const [requirementInput, setRequirementInput] = useState("");
  const [isStarting, setIsStarting] = useState(false);

  const projectId = useProjectStore((s) => s.projectId);
  const requirement = useProjectStore((s) => s.requirement);
  const status = useProjectStore((s) => s.status);
  const wsConnected = useProjectStore((s) => s.wsConnected);
  const humanInputRequest = useProjectStore((s) => s.humanInputRequest);
  const error = useProjectStore((s) => s.error);
  const errorRecoverable = useProjectStore((s) => s.errorRecoverable);
  const setProject = useProjectStore((s) => s.setProject);
  const reset = useProjectStore((s) => s.reset);

  const { sendMessage } = useWebSocket(projectId);
  const [service, setService] = useState("CHECKING");
  const [launchError, setLaunchError] = useState("");
  useEffect(() => {
    const linkedId = new URLSearchParams(window.location.search).get("project");
    if (/^project-[0-9a-f-]{1,64}$/.test(linkedId || "")) {
      setProject(linkedId, linkedId);
      return;
    }
    const saved = sessionStorage.getItem("devstudio.run");
    if (saved) {
      const { id, requirement } = JSON.parse(saved);
      setProject(id, requirement);
    }
  }, [setProject]);

  useEffect(() => {
    if (projectId) return;
    healthCheck().then(info => setService(!info.gemini ? "KEY REQUIRED" : !info.docker ? "START DOCKER" : "READY"))
      .catch(() => setService("SERVER OFFLINE"));
  }, [projectId]);

  const handleStart = useCallback(async () => {
    if (isStarting || !requirementInput.trim()) return;
    setLaunchError("");
    setIsStarting(true);
    try {
      const result = await createProject(requirementInput.trim());
      sessionStorage.setItem("devstudio.run", JSON.stringify({ id: result.projectId, requirement: requirementInput.trim() }));
      setProject(result.projectId, requirementInput.trim());
      setRequirementInput("");
    } catch (e) {
      setLaunchError(e.message);
    } finally {
      setIsStarting(false);
    }
  }, [requirementInput, setProject, isStarting]);

  const handleHumanResponse = useCallback(
    (data) => {
      return sendMessage({ type: "human_response", data });
    },
    [sendMessage]
  );

  const handleCancel = useCallback(() => {
    sendMessage({ type: "cancel" });
  }, [sendMessage]);

  const handleResume = useCallback(async () => {
    if (!projectId) return;
    try {
      useProjectStore.setState({ status: "running", error: null, errorRecoverable: false });
      await resumeProject(projectId);
    } catch (e) {
      useProjectStore.setState({ status: "error", errorRecoverable: true, error: `Resume failed: ${e.message}` });
    }
  }, [projectId]);

  const handleNewProject = useCallback(() => {
    history.replaceState(null, "", location.pathname);
    sessionStorage.removeItem("devstudio.run");
    reset();
  }, [reset]);

  return (
    <div className="app">
      <header className="header">
        <div className="header-left">
          <div className="logo">
            <span className="logo-mark">//</span>
            <span className="logo-text">DEVSTUDIO</span>
          </div>
          <span className="header-divider" />
          <span className="header-label">Jivan Tyagi</span>
        </div>
        <div className="header-right">
          <div className="conn-indicator">
            <span className={`conn-dot ${(projectId ? wsConnected : service === "READY") ? "live" : ""}`} />
            <span className="conn-label">{projectId ? (wsConnected ? "CONNECTED" : "RECONNECTING") : service}</span>
          </div>
          {projectId && !["running", "waiting_input"].includes(status) && (
            <button className="btn btn-text" onClick={handleNewProject}>
              NEW PROJECT
            </button>
          )}
        </div>
      </header>

      <main className="main">
        {!projectId ? (
          <div className="landing">
            <div className="landing-inner">
              <div className="landing-left">
                <p className="landing-pre">MULTI-AGENT AI SYSTEM</p>
                <h1 className="landing-title">
                  Plan, build,<br />
                  and test.
                </h1>
                <p className="landing-desc">
                  Describe your app and review the plan as it takes shape.
                  Follow code changes, answer questions, and check the result in Docker.
                </p>
              </div>
              <div className="landing-right">
                <div className="input-block">
                  <label htmlFor="requirement" className="input-label">PROJECT REQUIREMENT</label>
                  <textarea id="requirement" maxLength={12000}
                    value={requirementInput}
                    onChange={(e) => setRequirementInput(e.target.value)}
                    placeholder="Build a todo app with categories, due dates, and user authentication..."
                    rows={5}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleStart();
                    }}
                  />
                  {launchError && <p className="error-bar" role="alert">{launchError}</p>}
                  <div className="input-actions">
                    <button
                      className="btn btn-accent"
                      onClick={handleStart}
                      disabled={!requirementInput.trim() || isStarting}
                    >
                      {isStarting ? "INITIALIZING..." : "LAUNCH"}
                    </button>
                    <span className="input-shortcut">⌘ / Ctrl + Enter</span>
                  </div>
                </div>
                <ProjectExport />
                <div className="templates">
                  <span className="templates-label">TEMPLATES</span>
                  {[
                    "Blog platform with comments and tags",
                    "E-commerce store with admin panel",
                    "Real-time chat app with rooms",
                  ].map((ex) => (
                    <button
                      key={ex}
                      className="template-btn"
                      onClick={() => setRequirementInput(ex)}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="dashboard">
            <div className="req-bar">
              <div className="req-bar-left">
                <span className="req-label">TARGET</span>
                <span className="req-text" title={projectId}>{requirement}</span>
              </div>
              <div className="req-bar-right">
                <span className={`status-pill status--${status}`}>
                  {status === "running" && "RUNNING"}
                  {status === "waiting_input" && "AWAITING INPUT"}
                  {status === "complete" && "COMPLETE"}
                  {status === "error" && "ERROR"}
                  {status === "cancelled" && "CANCELLED"}
                  {status === "idle" && "IDLE"}
                </span>
                {["running", "waiting_input"].includes(status) && (
                  <button className="btn btn-text btn-sm" disabled={!wsConnected} onClick={handleCancel}>
                    ABORT
                  </button>
                )}
                {status === "error" && errorRecoverable && (
                  <button className="btn btn-accent btn-sm" disabled={!wsConnected} onClick={handleResume}>
                    RETRY
                  </button>
                )}
              </div>
            </div>

            {status === "error" && error && (
              <div className="error-bar">
                <span className="error-bar-label">ERROR</span>
                <span className="error-bar-msg">{error}</span>
                {errorRecoverable && (
                  <span className="error-bar-hint">Retry from the last saved step.</span>
                )}
              </div>
            )}

            <PipelineVisualizer />

            <div className="dashboard-grid">
              <div className="dashboard-col">
                <LogStream />
              </div>
              <div className="dashboard-col">
                <OutputPanel />
              </div>
            </div>

            {humanInputRequest && (
              <HumanInputPanel
                request={humanInputRequest}
                connected={wsConnected}
                onSubmit={handleHumanResponse}
              />
            )}

            <TokenBudgetBar />
          </div>
        )}
      </main>
    </div>
  );
}
