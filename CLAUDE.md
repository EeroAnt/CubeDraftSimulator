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
  - Server: `cd Server && npm ci && npm run lint && npm test` (Vitest integration tests, see `Server/tests/README.md`)
  - Flask: `cd Flask_server && pip install -r requirements.txt && python -m pytest Tests` *(needs a throwaway Postgres; see below)*

## Testing status

- `Flask_server/Tests/` are integration tests against a throwaway PostgreSQL. `Tests/conftest.py` creates a fresh `cubedraft_test_*` database, loads the repo's `schema.sql` and a small made-up cube (`Tests/support/seed.py`, never production data), and drops it afterwards. Connection comes from `TEST_DB_HOST`/`TEST_DB_PORT`/`TEST_DB_USER`/`TEST_DB_PASSWORD` (default `127.0.0.1:55432`, `postgres`/`postgres`); non-local hosts are refused unless `TEST_DB_ALLOW_REMOTE=1`. Without a reachable server the tests are skipped. `Tests/extra_packs_test.py` also tests the cube manager's extra packs (`Database_Content_Service/operations/extra_packs.py`), which import `create_normal_packs` from `Flask_server/src/operations/draft/packs.py`: keep its signature in step.
  - Windows: `.\run_flask_tests.ps1` needs only Docker. It starts a Postgres container, runs pytest in a `python:3.10-slim` container with the repo mounted (nothing installed on the host), and removes the Postgres container. The owner avoids installing Python packages globally, so keep it that way.
  - Linux sandbox: start a local Postgres on port 55432 (e.g. `initdb` + `pg_ctl` from `/usr/lib/postgresql/*/bin`, or `docker run -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=postgres postgres:18-alpine`), then run pytest.
- `Server/` has Vitest integration tests in `Server/tests/`: the real server over WebSockets, with a fake Flask HTTP API and mocked AI calls. `Simulator/` has no tests.
- Preferred direction: Vitest for both Node and React code; pure logic first (`Server/service/Utils.js`, `DraftFunctions.js`, `DraftSetup.js`), then multi-client WebSocket integration tests with mocked Flask and AI calls.
- `Server/index.js` starts the server on import; tests use `startServer()` from `Server/service/StartServer.js` instead.
- CI: `.github/workflows/tests.yml` runs both suites (`Flask integration tests`, `Server integration tests`) and a `Lint` job (ESLint for `Server/` and `Simulator/`, failing on any warning) on every PR (into `main`, `release` or any other branch; no push trigger, since both branches only change through PRs), with a Postgres service container and no secrets. All three are meant to be required checks for merging to `main`. Keep the workflow in step when test setup changes (new env vars, Python/Node versions, new suites). The server tests need Node 22.12+.

## Rules

- Work on a feature branch and open a PR against `main`. Never push to `main` or `release`. All CI jobs (both test suites and lint) must pass before merging.
- **`release` deploys to production** (`.github/workflows/deploy_prod.yml`). Don't modify deploy workflows, Dockerfiles, `deploy-aci.yaml` or `terraform/` unless the task asks for it, and call it out in the PR if you do.
- Never commit secrets or `.env` files. Use placeholder values in examples and tests.
- Keep changes focused on the task. No drive-by refactors or reformatting of unrelated files.
- Don't change the WebSocket message format without updating both the frontend and the server in the same PR.
- Keep docs in step with code: when a change affects behaviour, setup, configuration, schema or anything described in `Documentation/`, `CLAUDE.md` or a README, update those docs in the same PR. Don't leave docs for a follow-up.
- In the PR description, say what changed, how you tested it, and anything you couldn't test (e.g. because it needs the DB).
