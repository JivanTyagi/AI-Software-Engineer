// Real graph, Docker and Compose. Only the model responses are fixtures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { buildGraph } from "../src/config/graph.js";
import { initGemini } from "../src/utils/gemini.js";
import { destroySandbox, getSandboxPath } from "../src/utils/sandboxManager.js";

const page = "frontend/src/pages/Home.jsx";
const route = "backend/src/routes/notes.js";
const responses = [
  {status:"spec_ready", spec:{appName:"Notes", features:["List notes"], pages:["Home"]}},
  {entities:[{name:"Note", tableName:"notes", routeFile:"notes", apiPath:"/api/notes"}]},
  {databaseType:"postgresql", tables:[{name:"notes", fields:[{name:"id", type:"SERIAL", constraints:["PRIMARY KEY"]}]}]},
  {apiEndpoints:[{method:"GET", path:"/api/notes", relatedTable:"notes"}]},
  {frontendPages:[{name:"Home", route:"/"}]},
  {folderStructure:"", dependencies:{
    backend:{dependencies:{express:"4.22.1", cors:"2.8.6", dotenv:"16.6.1", pg:"^8.11.0"}},
    frontend:{
      dependencies:{react:"18.3.1", "react-dom":"18.3.1", "react-router-dom":"^6.20.0", axios:"^1.6.0"},
      devDependencies:{vite:"^5.4.0", "@vitejs/plugin-react":"^4.3.0", tailwindcss:"^3.4.0", postcss:"^8.4.0", autoprefixer:"^10.4.0"}
    }
  }},
  {phases:[{phaseNumber:1, phaseName:"Integration", tasks:[{taskId:"notes-1", title:"List notes", filesToCreate:[route,page]}]}]},
  {path:route, content:"import { Router } from 'express';\nimport { pool } from '../config/db.js';\nconst router = Router();\nrouter.get('/', async (req,res) => res.json((await pool.query('SELECT id FROM notes')).rows));\nexport default router;"},
  {path:page, content:"export default function Home() { return <h1>Notes</h1>; }"},
  {files:[{path:route, exports:["router"]},{path:page, exports:["Home"]}]},
  {verdict:"approved", issues:[]},
  {style:"ES modules"},
];
process.env.GEMINI_REQUESTS_PER_MINUTE = "60000"; // Fixture responses only
initGemini("mock").models.generateContent = async () => ({
  text: JSON.stringify(responses.shift() || {verdict:"approved"}),
  candidates:[{finishReason:"STOP"}],
});
const graph = buildGraph();
const config = { configurable: {thread_id:"test-deployment"}, recursionLimit:35 };
try {
  const final = await graph.invoke({userRequirement:"List notes"}, config);
  assert.equal(final.executionResult.result, "pass");
  const response = await fetch("http://127.0.0.1:15173/api/notes");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
  console.log("Verified generated frontend, proxy, API and database");
} finally {
  const id = (await graph.getState(config)).values.sandboxId;
  if (id && getSandboxPath(id)) {
    try {
      execFileSync("docker", ["compose", "-f", "docker-compose.yml", "down", "--volumes", "--rmi", "local"], {cwd:getSandboxPath(id), stdio:"pipe"});
    } catch (e) { console.warn(e.stderr?.toString()); }
    destroySandbox(id);
  }
}
