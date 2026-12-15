import { publishSource } from "../services/publishSource.js";
import { Router } from "express";
import { ExportError, listSources } from "../services/sourceExport.js";
import { sourceZip } from "../services/exportGit.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", async (req, res, next) => {
  try {
    res.json({ projects: await listSources() });
  } catch (error) { next(error); }
});

router.get("/:id/source.zip", async (req, res, next) => {
  try {
    const zip = await sourceZip(req.params.id);
    res.attachment(req.params.id + ".zip").send(zip);
  } catch (error) { next(error); }
});

router.post("/:id/github", async (req, res, next) => {
  // The app checks the Origin against its local allowlist before dispatch.
  if (!req.get("Origin") || !req.is("application/json") || req.get("X-DevStudio-Action") !== "publish") {
    return res.status(403).json({ error: "Publish from the DevStudio dashboard." });
  }
  try {
    res.status(201).json(await publishSource(req.params.id, req.body?.repository));
  } catch (error) { next(error); }
});

router.use((error, req, res, next) => {
  if (error instanceof ExportError) return res.status(error.status).json({ error: error.message });
  console.error("Project export failed", error.code || error.name);
  res.status(500).json({ error: "Export failed. Check that Git is installed and the project files are readable." });
});

export default router;
