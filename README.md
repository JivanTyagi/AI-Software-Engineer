# DevStudio AI

DevStudio turns a project brief into a full-stack web app you can run locally. A LangGraph workflow coordinates Gemini agents that plan the app, write code, review changes and test the result in Docker. The React dashboard lets you answer questions, follow each task and open the generated application.

**Maintained by Jivan Tyagi** · [Quick start](#quick-start) · [Export](#export-a-generated-app) · [Workflow](#workflow) · [Configuration](#configuration) · [Tests](#tests)

## Quick start

Install Node.js 22.12 or newer, npm, Git 2.28 or newer, unzip, curl and Docker with Compose. Start Docker and get a [Gemini API key](https://aistudio.google.com/apikey).

From the repository root, install both packages and create a local configuration file.

```sh
npm run setup
cp -n .env.example .env
```

Set `GEMINI_API_KEY` in the root `.env`, then start the server.

```sh
npm start
```

Open [DevStudio](http://127.0.0.1:3000) and try this brief.

> Build a reading list with a title, author and reading status for each book. Add a filter for unread books. Use PostgreSQL and skip login.

Select **Launch**, answer any clarification questions and follow the build in the dashboard. The first run can take several minutes while Docker downloads images and installs dependencies. Open **Result** to find the sandbox ID and launch the application.

> [!IMPORTANT]
> Launching a project sends your brief and relevant generated code to Gemini. Requests may incur charges. Keep credentials and private data out of prompts. The dashboard checks that a key is configured. Model access and quota are checked when a request runs.

## Export a generated app

Open **Result** after a run or choose an existing sandbox under **Saved Projects** on the home screen. Saved Projects reads local folders independently of Redis. A project appears once both package manifests exist. Wait for generation to finish before exporting a complete application.

| Action | What happens |
| --- | --- |
| **Download ZIP** | Saves the current files in a folder named after the sandbox. Extract the archive and follow `DEVSTUDIO-SETUP.md` to create a fresh local signing secret. |
| **Open in VS Code** | Requests that the local VS Code installation open the original sandbox folder. Edits affect those files directly. If your browser cannot open the link, extract the ZIP and use **File → Open Folder** in your editor. |
| **GitHub** | Publishes a clean snapshot as one initial commit on `main`. The sandbox’s local Git history and remotes stay unchanged. |

### Publish to GitHub

1. Download and review the ZIP. Remove any private data from the sandbox before publishing. The server reads the files again when you push.
2. [Create an empty GitHub repository](https://github.com/new) in your account. Leave the README, license and gitignore options unchecked. Choose private visibility for unpublished work.
3. Configure your Git name, email and HTTPS credentials on the machine running DevStudio. Git must already be able to authenticate without a terminal prompt.
4. Select **GitHub**, enter `owner/repository` or its GitHub HTTPS URL, and click **Push to GitHub**. Open the returned link to verify the commit. Never paste a token into the repository field.

Publishing rejects repositories with existing refs. For subsequent changes, clone that repository, copy in your updated source and commit normally.

### Snapshot contents

Both ZIP and GitHub use the same filtered copy. It includes the frontend, backend, lockfiles, Docker configuration and available schema or migration files such as `init.sql`. Database volumes and live records are separate. A fresh database starts from the included setup files.

The exporter excludes environment files, Git history, hidden settings, dependency directories, build artifacts, uploads, common credential files and symbolic links. It respects project ignore rules and checks for a limited set of embedded credentials. Always review the contents for other secrets, personal data and licensing obligations. The limit is 5,000 files and 50 MiB per export.

## Workflow

```mermaid
flowchart LR
  A[Project brief] --> B[Clarify requirements]
  B --> C[Design and validate blueprint]
  C --> D[Plan tasks]
  D --> E[Write code]
  E --> F[Review and test]
  F -->|Fix needed| E
  F -->|Passed| S[Save Git snapshot]
  S -->|Next task| E
  S -->|All phases verified| G[Build with Docker Compose]
  G --> H[Check frontend, API and database]
```

- **Dashboard** — React, Vite and Zustand display live WebSocket updates, task progress, estimated usage and requests for human input.
- **Orchestration** — Express and LangGraph coordinate the agents. Redis Stack can persist checkpoints across restarts.
- **Generated apps** — A React frontend talks to an Express API backed by PostgreSQL or MongoDB. Nginx serves the built frontend and proxies API requests.

| Directory | Contents |
| --- | --- |
| `dashboard/src/` | Dashboard components, project state and WebSocket client |
| `server/` | REST routes, WebSocket handlers and run management |
| `src/agents/` | Planning, code generation, validation, review and debugging |
| `src/config/` | Workflow graph and shared state |
| `src/nodes/` | Task selection, sandbox setup, snapshots and deployment checks |
| `src/utils/` | Gemini client, rate limiting, Docker and Redis helpers |
| `tests/` | Offline checks, live model tests and Docker integration tests |

## Configuration

Edit the root `.env` and restart DevStudio after changes. The dashboard connects through the same origin and needs no API key.

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Required for generation | Server-side Gemini credential |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Model available to your Google project |
| `GEMINI_REQUESTS_PER_MINUTE` | `14` | Request pacing per model in each running process |
| `TOKEN_BUDGET` | `2` | Estimated dollar threshold checked before requests. Actual charges may differ |
| `SERVER_PORT` | `3000` | Local API and built dashboard port |
| `FRONTEND_URL` | `http://localhost:5173` | Allowed development dashboard origin |
| `REDIS_URL` | Empty | Set to `redis://localhost:6379` for persistent checkpoints |

## Run and recover projects

Use `npm run dev` for hot reload at [localhost:5173](http://localhost:5173). To work from the terminal, run the CLI instead.

```sh
npm run cli -- "Build a reading list with PostgreSQL"
```

**Generated files** live in `sandboxes/<sandbox-id>/`. Each sandbox has its own Git history. Generated projects, local environment files, installed dependencies and build output are excluded from this repository. Back up any generated apps you want to keep separately.

**Local ports** are shared across generated apps. Run one deployment at a time. The [generated frontend](http://127.0.0.1:15173) uses port 15173 and the [generated API](http://127.0.0.1:15000/api/health) uses port 15000. From the generated sandbox directory, run `docker compose down` to stop the deployment or `docker compose up -d --build` to restart it. The separate development containers named `aidev-*` can be stopped in Docker Desktop after the run.

**Recovery** works best when Redis is enabled before the run. DevStudio attempts to start Redis Stack locally and falls back to memory if unavailable. In-memory checkpoints expire when the server exits. Save the project ID from the server log. Refresh the dashboard to reconnect, or select **Retry** after a recoverable error. To resume a pending checkpoint from the terminal, stop the original run and replace `PROJECT_ID` below with its full ID.

```sh
npm run cli -- --resume PROJECT_ID
```

A checkpoint requires the existing sandbox files. It cannot recover a deleted directory.

## Tests

| Command | What it checks | Requirements |
| --- | --- | --- |
| `npm test` | Graph routing, blueprint validation, imports, quota handling, cancellation, checkpoint recovery, ZIP contents and Git publishing to a temporary local repository | Local dependencies only |
| `npm run build` | Production dashboard build | Local dependencies only |
| `npm run test:sandbox` | Container setup, file operations, Git snapshots and rollback | Docker |
| `npm run test:deployment` | Temporary app, frontend proxy, API and database query with simulated Gemini responses | Docker and free ports 15000 and 15173 |
| `npm run test:pm`, `npm run test:architect`, `npm run test:planner` | Live agent responses | Gemini key and available quota |

## Troubleshooting

- **Gemini 404** — Check that the configured model supports generation for your account.
- **Gemini 429** — A **WAIT** log entry signals an automatic retry. Lower the request rate if other processes share your quota. Daily limits may require a reset.
- **Backend startup failure** — Run `docker compose logs --tail=60 backend` from the sandbox directory and check the first error for missing dependencies or incompatible imports.
- **Dashboard unavailable** — Check [server health](http://127.0.0.1:3000/api/health) and confirm the configured port is available. Synchronous Docker commands can temporarily delay responses.

## Scope and attribution

This project is a customized version of an existing codebase, maintained for local use by a single trusted operator. The server can install packages and execute generated code in containers with writable project mounts and network access. Keep it on loopback and review generated code before using sensitive data.

The source copy did not include an upstream license file. Confirm the original license and attribution requirements before redistributing the code.
