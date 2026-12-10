# CubeDraftSimulator: notes for agents

A multiplayer web app for drafting a 3000+ card MTG Commander cube. Players draft in real time over WebSockets, build decks, and draft data is stored for analytics. A live version runs in production; treat it with care.

## Architecture

Three containers (see `docker-compose-dev.yml`):

| Part | Folder | Stack | Port |
|---|---|---|---|
| Frontend | `Simulator/` | React 18 + Vite, `react-use-websocket`, react-bootstrap | 5173 |
| Game server | `Server/` | Node.js (ES modules), `ws` | 3001 |
| DB API | `Flask_server/` | Flask + gunicorn, psycopg2 → PostgreSQL | 5002 |

- Frontend ↔ game server: WebSocket. Messages are encrypted with a shared key (`MY_ENCRYPTION` on the server, `VITE_MY_ENCRYPTION` in the frontend); see `Server/service/encryption.js`.
- Game server → DB API: HTTP via `FLASK_URL` (`Server/service/DataBaseCommunications.js`).
- DB API → PostgreSQL (hosted remotely; TODO: fill in where). **No database is reachable from agent sandboxes.**
- `Documentation/` is partly out of date (e.g. card count, database location). When code and docs disagree, trust the code and point out the mismatch in the PR.
- NPC drafters call Azure AI endpoints (`Server/service/AI/`). **No AI keys are available in agent sandboxes**; mock these calls.
- All game state is in memory in `Server/service/State.js` (plain objects shared across modules).

Other folders, usually out of scope unless the task says so: `CubeStats/` (analytics site), `Database_Content_Service/` (local CLI for cube management), `terraform/` (Azure infra), `SharedDBConnection/`.

More detail: `Documentation/TechnicalOverview.md`, `Documentation/Backend.md`, `Documentation/FrontEnd.md`, `Documentation/FlaskAPI.md`.

## Running things

- The owner develops on Windows with PowerShell 5.1. Helper scripts in the repo root are `.ps1` (`run_dev.ps1` starts the dev stack with docker-compose). Write any new helper scripts for the owner in PowerShell 5.1-compatible syntax.
- Agent sandboxes are Linux; run tools directly there:
  - Frontend: `cd Simulator && npm ci && npm run lint && npm run build`
  - Server: `cd Server && npm ci && npm test` *(no test runner yet; adding one is planned)*
  - Flask: `cd Flask_server && pip install -r requirements.txt && python -m pytest Tests` *(current tests need a live DB and are stale; see below)*

## Testing status

- `Flask_server/Tests/` tests call `generate_pools(specs)`, but the function is now `generate_pools(specs, cur, conn)`, and they require a live PostgreSQL. Treat them as broken until fixed.
- `Server/` and `Simulator/` have no tests.
- Preferred direction: Vitest for both Node and React code; pure logic first (`Server/service/Utils.js`, `DraftFunctions.js`, `DraftSetup.js`), then multi-client WebSocket integration tests with mocked Flask and AI calls.
- `Server/index.js` starts the server on import. Integration tests will need it refactored to export a start function. Keep that refactor small and behaviour-preserving.

## Rules

- Work on a feature branch and open a PR against `main`. Never push to `main` or `release`.
- **`release` deploys to production** (`.github/workflows/deploy_prod.yml`). Don't modify deploy workflows, Dockerfiles, `deploy-aci.yaml` or `terraform/` unless the task asks for it, and call it out in the PR if you do.
- Never commit secrets or `.env` files. Use placeholder values in examples and tests.
- Keep changes focused on the task. No drive-by refactors or reformatting of unrelated files.
- Don't change the WebSocket message format without updating both the frontend and the server in the same PR.
- In the PR description, say what changed, how you tested it, and anything you couldn't test (e.g. because it needs the DB).
