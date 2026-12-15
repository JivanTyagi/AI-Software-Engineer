import "dotenv/config";
import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { initGemini } from "../src/utils/gemini.js";
import { dockerReady } from "../src/utils/sandboxManager.js";
import projectRoutes from "./routes/projects.js";
import exportRoutes from "./routes/exports.js";
import { initWebSocket } from "./ws/handler.js";

const port = Number(process.env.SERVER_PORT || 3000);
const origins = new Set([
  process.env.FRONTEND_URL || "http://localhost:5173",
  "http://127.0.0.1:5173",
  `http://localhost:${port}`,
  `http://127.0.0.1:${port}`,
]);
const allowed = req => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "")
  && (!req.headers.origin || origins.has(req.headers.origin));

if (process.env.GEMINI_API_KEY) initGemini(process.env.GEMINI_API_KEY);
const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  if (!allowed(req)) return res.status(403).json({ error: "Origin or host denied" });
  res.set("X-Content-Type-Options", "nosniff");
  next();
});
app.use(cors({ origin: [...origins] }));
app.use(express.json({ limit: "64kb" }));
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", gemini: !!process.env.GEMINI_API_KEY, docker: dockerReady() });
});
app.use("/api/projects", projectRoutes);
app.use("/api/exports", exportRoutes);
app.use("/api", (req, res) => res.status(404).json({ error: "Unknown API route" }));
app.use(express.static(fileURLToPath(new URL("../dashboard/dist/", import.meta.url))));
app.use((err, req, res, next) => {
  res.status(err.status || 500).json({ error: err.status === 413 ? "Request too large" : "Invalid request" });
});

const server = createServer(app);
initWebSocket(new WebSocketServer({
  server, path: "/ws", maxPayload: 65536,
  verifyClient: ({ req }) => allowed(req),
}));
server.listen(port, "127.0.0.1", () => console.log(`DevStudio • http://127.0.0.1:${port}`));
