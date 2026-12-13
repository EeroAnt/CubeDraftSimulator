# Server tests

Run them with `npm test` from `Server/` (`npm run test:watch` to keep them
running). No database, Flask server or AI keys are needed. Vitest 5 needs
Node 22.12 or later. CI runs these tests on every pull request
(`.github/workflows/tests.yml`).

## How it works

- Each test file starts the real game server (`service/StartServer.js`) on a
  free port, plus a fake Flask API (`helpers/fakeFlask.js`). `FLASK_URL`
  points at the fake, so `DataBaseCommunications.js` and axios run as usual.
  The fake builds tables and packs in the same shape as
  `Flask_server/src/operations/draft/draft_setup.py` and records every
  request, including the `/draftdata` POST. Put statuses in
  `flask.config.draftDataFailures` (e.g. `[503]`) to make the next
  `/draftdata` POSTs fail, and shorten `draftDataRetry.delaysMs` from
  `DataBaseCommunications.js` so the retries run quickly.
- `helpers/testClient.js` is a WebSocket client that behaves like the
  frontend: it encrypts what it sends, decrypts what it gets and sends an
  `Ack` for every message (turn off `autoAck` to test retries). Pass
  `{ clientId }` to send a per-tab id like the frontend does, or
  `{ autoPong: false }` to make a client ignore pings, so the server sees a
  connection that died without closing. `client.closed` resolves with the
  close code.
- `setup.js` mocks the Azure OpenAI calls (`AI/LLMCalls.js`, `AI/Caller.js`)
  and `NPCResults.js`, so NPCs pick the first card in a pack and never touch
  the network or disk. Change that in a test with
  `vi.mocked(pickCardWithLLM).mockImplementation(...)`.
- `startHarness(flaskOptions, serverOptions)` passes `serverOptions` to
  `startServer`, e.g. `{ heartbeatMs: 300 }` for a fast heartbeat.
- `helpers/harness.js` has shortcuts: `createLobby`, `join`, `startDraft`
  (with `npcs: n`), and `autoPick`, which keeps a client picking until the
  draft reaches deckbuilding.

Tests run against real timers (200 ms message queue, 500 ms draft loop), so
a full draft takes a few seconds. Use small packs (`startHarness({ packSize:
3 })`) and few rounds. Server state lives in module-level objects in
`State.js`; each test file gets its own copy, and tests inside a file use
unique draft tokens so they don't collide.
