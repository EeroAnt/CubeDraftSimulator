# Flask API

## Purpose
Serves as the backend interface for managing draft setup and handling draft data transmission between the Node.js backend and the PostgreSQL database. It provides a minimal but essential set of endpoints for initializing drafts and receiving results.

## Accessed by
- The Node.js backend, which makes HTTP requests (to `FLASK_URL`) to trigger draft generation or send draft results
- Manual access for testing or development via the root index page

## Routes

### `GET /`
- Serves a basic HTML page (`index.html`) that introduces the API.
- Originally used when the Flask API was run independently.
- **Note:** This route is not exposed externally (the ACI only exposes ports 80 and 3001) and is not used by the draft app.
- Retained for potential future use (e.g., manual access, testing, or health checks).

---

### `GET /<player_count>/<identifier>/<commander_packs_included>/<normal_rounds>/<multi_ratio>/<generic_ratio>/<colorless_ratio>/<land_ratio>`

- Main endpoint for setting up a new draft
- Triggers the creation of randomized packs based on the provided configuration
- Returns the full draft configuration as a JSON object

**Parameters:**
- `player_count` — Number of players, 1–9
- `identifier` — Draft token, at most 10 characters; also used to name the generated file
- `commander_packs_included` — 1 or 0
- `normal_rounds` — Number of draft rounds (default: 8)
- `multi_ratio`, `generic_ratio`, `colorless_ratio`, `land_ratio` — Define the composition of the uncut pack used in structured pack generation

**Responses:**
- Invalid `player_count` or `identifier`: HTTP 400 with a plain error string (`"Invalid player count"` / `"Invalid identifier"`)
- The cube can't supply enough cards for the configuration (`check_cube_size`): HTTP 200 with `{"state": "Setup Failed", "errors": [...]}`
- Success: HTTP 200 with
  ```json
  {
    "state": "Setup Complete",
    "table": { "seat0": { "main": [], "side": [], "packAtHand": {"cards": [], "picks": []}, "queue": [], "tags": [], "token": "aB3x" }, ... },
    "rounds": { ... }
  }
  ```
  Each seat gets a random 4-character `token`, which players later use to rejoin a draft.

**Notes:**
- Parameters are passed as URL path variables (not query params)
- The `uncut_pack_size` is calculated as:  
  `multi_ratio + 5 * generic_ratio + colorless_ratio + land_ratio`
- The number of structured packs is calculated as  
  `ceil(15 * normal_rounds * player_count / uncut_pack_size)` to ensure full coverage
- The partner rule and NPC-only options of a draft are handled entirely by the Node.js backend and are not sent here

---

### `POST /draftdata`
- Receives the results of a completed draft in JSON format (built by `Server/service/DraftDataParser.js`):
  ```json
  {
    "packs": [[cardId, ...], ...],
    "pools": [{"username": "...", "seatToken": "...", "draftToken": "...", "cards": [cardId, ...]}, ...],
    "draftDataDecision": true
  }
  ```
- Passes the data to `send_draft_data`, which:
  - Always inserts every player's pool into `drafts`
  - Inserts `packs` into `picked_commander_packs` (5-card packs) or `picked_packs` (all others) only when `draftDataDecision` is true
  - Commits each row separately; failed rows are logged and skipped
- Returns `503` with `"database unavailable"` when it can't connect to the database. Nothing is written in that case, and the game server sends the same data again (see `sendDraftData` in `Backend.md`)
- Otherwise returns the string `"success"`, even if some or all inserts failed
- The route also accepts `GET`, but it expects a JSON body either way
- Planned improvements:
  - Return more detailed information, such as:
    - Number of records inserted
    - Validation results (e.g., missing or malformed data)
    - Error handling for edge cases (e.g., duplicate entries, DB write failures)

---

## Internals
- Uses `Flask-RESTful` to define the JSON-returning route
- Draft setup: `src.operations.setup_server.setup` opens a DB connection and calls `src.operations.draft.draft_setup.setup_draft`, which checks the cube size, generates pools, builds commander and normal packs, deals them and builds the table
- Input validation is handled via `api_parameter_errors`, which ensures identifiers are valid and player counts are within range
- The finished setup (or the `Setup Failed` result) is written to `templates/draft<identifier>.json`, then read back and returned by the route
- DB connection settings come from environment variables; see [PostgreSQL.md](./PostgreSQL.md)

## Testing
Integration tests in `Flask_server/Tests/` run against a throwaway PostgreSQL, never the real database:

- `Tests/conftest.py` creates a fresh `cubedraft_test_*` database, loads `schema.sql` from the repository root, seeds a small made-up cube (`Tests/support/seed.py`) and drops the database when the run ends. Tables the API writes to are emptied after each test.
- The tests connect with `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER` and `TEST_DB_PASSWORD` (defaults `127.0.0.1`, `55432`, `postgres`, `postgres`), separate from the app's `DB_*` variables. Non-local hosts are refused unless `TEST_DB_ALLOW_REMOTE=1`. If no server is reachable the tests are skipped, unless `TEST_DB_REQUIRED=1` is set (CI sets it), in which case they fail.
- They cover pool generation, draft setup, the draft setup route, `POST /draftdata`, and that `table_generation_queries.py` matches `schema.sql`. `Tests/extra_packs_test.py` and `Tests/player_pool_test.py` also cover the cube manager's extra packs and player pool print (see [DCS.md](./DCS.md#extra-packs)), which reuse the draft setup's pack building.

On Windows, run `.\run_flask_tests.ps1` from the repository root. Only Docker Desktop is needed: the script starts a `postgres:18-alpine` container on a private Docker network, runs pytest in a `python:3.10-slim` container (the same Python as `Flask_Dockerfile`) with the repository mounted and the requirements installed inside it, then removes the Postgres container and the network. Nothing is installed on the host; pip downloads are cached in the `cubedraft-flask-pip-cache` Docker volume. Options: `-PytestArgs '-k routes -x'` passes arguments to pytest, `-KeepDb` leaves Postgres running on `127.0.0.1:55432`, and `-PythonExe <path>` runs pytest with a Python you already set up (such as a virtualenv) instead of the container.

Elsewhere, start any local Postgres on port 55432 and run `python -m pytest Tests` in `Flask_server`.

In CI, the `Flask integration tests` job of `.github/workflows/tests.yml` runs the same tests on Python 3.10 against a `postgres:18-alpine` service container; see [TechnicalOverview.md](./TechnicalOverview.md#ci-tests).

## Notes
- Currently deployed as one of the three containers in the Azure Container Instance, served by gunicorn (2 workers, 120 s timeout) on port 5002
- The API is designed for internal use by the draft app backend and is not publicly documented or authenticated
