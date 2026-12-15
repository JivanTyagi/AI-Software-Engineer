import test from "node:test";
import assert from "node:assert/strict";
import { backendImportErrors } from "../src/utils/backendImports.js";
import { routerMount } from "../src/nodes/assembleEntryPoints.js";
import { startupError } from "../src/nodes/deploymentVerifier.js";

test("catch missing production packages and default imports before deployment", () => {
  const check = code => backendImportErrors("backend/src/models/user.js", code,
    { dependencies: { bcryptjs: "2", dotenv: "16" } },
    [{ path: "backend/src/config/db.js", defaultExport: null }]);
  const errors = check("import bcrypt from 'bcrypt';\nimport pool from '../config/db.js';");
  assert.equal(errors.length, 2);
  assert.match(errors[0], /bcryptjs/);
  assert.match(errors[1], /no default export/);
  assert.deepEqual(check("import bcrypt from 'bcryptjs';\nimport { pool } from '../config/db.js';\nimport 'dotenv/config';\nimport fs from 'node:fs';"), []);
});

test("avoid mounting the same resource twice", () => {
  assert.equal(routerMount("router.get('/task-items/:id', fn)", "/api/task-items"), "/api");
  assert.equal(routerMount("router.post('/auth/login', fn); router.get('/users/me', fn)", "/api/users"), "/api");
  assert.equal(routerMount("router.get('/:id', fn)", "/api/task-items"), "/api/task-items");
});

test("deployment reports the missing module before a long stack trace", () => {
  const cause = "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'bcrypt'";
  assert.equal(startupError("backend-1 | " + cause + "\n" + "backend-1 | at ModuleLoader\n".repeat(25)), cause);
});
