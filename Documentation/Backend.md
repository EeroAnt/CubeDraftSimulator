# Node.js Backend

## Purpose
Real-time WebSocket server that manages draft sessions, synchronizes state between players, handles pack distribution, and coordinates the entire draft lifecycle from lobby creation to post-draft deckbuilding.

## Accessed by
- React frontend via WebSocket connections
- The backend itself calls the Flask API over HTTP (draft setup and draft results); Flask never calls the backend
- NPC system (AI drafters interact through the same state and pick mechanisms)

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         Connection Layer                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│  WebSocket Server (port 3001)                                               │
│       │                                                                     │
│       ▼                                                                     │
│  New Connection ──► UUID assigned ──► Message queue created                 │
│       │                                                                     │
│       ▼                                                                     │
│  handleMessage() ──► decrypt ──► route by type ──► execute action           │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                    ┌───────────────┼───────────────┐
                    ▼               ▼               ▼
              ┌──────────┐   ┌──────────┐   ┌──────────┐
              │  Lobby   │   │  Draft   │   │   Deck   │
              │  Setup   │   │  Engine  │   │ Building │
              └──────────┘   └──────────┘   └──────────┘
                    │               │               │
                    ▼               ▼               ▼
              createLobby    handlePick      setCommander
              joinLobby      passPackTo...   moveCards
              startDraft     dealPacks       removeCommander
              addNPC/removeNPC               tagCards/removeTag
```

## Core Components

### index.js — Server Entry Point

Initializes the HTTP server, WebSocket server, and global intervals.

**Startup Sequence:**
1. Loads `.env` with `dotenv` if the file exists
2. Creates HTTP server and WebSocket server on port 3001 (bound to `0.0.0.0`)
2. On each new connection:
   - Assigns a UUID to the connection
   - Initializes an empty message queue
   - Starts a 200ms interval for processing queued messages
   - Creates a user object with empty username and token
3. Registers `handleMessage` and `handleClose` event handlers
4. Starts a 2-second interval for broadcasting lobby updates

The server starts as a side effect of importing `index.js`; there is no exported start function yet.

**Global Error Handling:**
- Catches uncaught exceptions and unhandled promise rejections
- Logs errors without crashing the server

---

### State.js — Centralized State Store

All server state is stored in exported objects. No database persistence during active drafts — state lives in memory.

| Export | Purpose |
|--------|---------|
| `connections` | Map of UUID → WebSocket connection |
| `users` | Map of UUID → user object (username, token, seat reference) |
| `drafts` | Map of draft token → draft object |
| `intervalIDs` | Map of UUID/token → interval references for cleanup |
| `messageQueues` | Map of UUID → array of pending messages |
| `last_acked_message` | Ack token of the message currently in flight per connection (`null` when none) |
| `last_updated_draftstate` | Declared but not used |
| `retryCounts` / `retryTimers` | Retry state for unacknowledged messages |
| `broadcastedQueues` / `draftStates` | Deduplication state for broadcasts |
| `lastBroadcastTimestamps` | Throttling for periodic broadcasts |
| `npcStates` | `Map` of NPC UUID → NPC state (used by `NPC.js` and the AI module) |
| `clientIndex` | Round-robin index for LLM client rotation |

**Note:** The `nextClientIndex(total)` function rotates through LLM endpoints and is used by the AI module.

---

### WebSocketHandler.js — Message Router

Central dispatcher that decrypts incoming messages and routes them to appropriate handlers.

**Message Flow:**
1. Receive raw WebSocket message (an encrypted base64 string)
2. Decrypt using XOR cipher with shared key (`MY_ENCRYPTION`)
3. Parse JSON and extract message type. If the message has a `clientId` (the frontend adds its per-tab id to every message), store it on the user object
4. Route to handler based on type
5. Handler queues response via `queueMessage()`

**Supported Message Types:**

| Type | Handler | Description |
|------|---------|-------------|
| `Connect` | — | Logs new connection |
| `Login` | — | Sets username on user object |
| `Create Lobby` | `createLobby()` | Initializes new draft via Flask API |
| `Get Lobbies` | `broadcastLobbies()` | Marks user as browsing lobbies |
| `Join Lobby` | `joinLobby()` | Adds user to existing draft |
| `Rejoin Lobby` | `joinLobby()` | Reconnects with username restoration; replaces a stale entry with the same `clientId` |
| `Start Draft` | `startDraft()` | Begins draft, assigns seats |
| `Pick` | `handlePick()` | Processes card selection (optionally with tags) |
| `Tag` | `tagCards()` + `sendCards()` | Adds tags to cards in the player's pool |
| `Remove Tag` | `removeTag()` + `sendCards()` | Removes one tag from one card |
| `Give Last Card` | `giveLastCard()` | Canal Dredger special ability |
| `Set Commander` | `setCommander()` | Moves card to commander zone |
| `Remove Commander` | `removeCommander()` | Returns commander to main/side |
| `Move Cards` | `moveCards()` | Transfers cards between zones |
| `Rejoin Draft` | `rejoinDraft()` | Reconnects to in-progress draft; takes the seat back from a stale connection with the same `clientId` |
| `Draft Data Decision` | `sendDraftData()` | Submits results to database |
| `Get Seat Token` | — | Returns player's seat token |
| `Add NPC` | `addNPC()` | Adds AI drafter to lobby |
| `Remove NPC` | `removeNPC()` | Removes AI drafter from lobby |
| `Export Draft` | `exportDraft()` | Sends the whole draft object back to the requester as JSON |
| `Ack` | — | Acknowledges received message |

**Connection Cleanup (`handleClose`):**
- Clears message processing interval
- Removes player from draft's player list
- If the draft allows NPC-only play (`allow_npc_only`) and is drafting, an NPC takes over the seat (`replaceSeatWithNPC`); otherwise the seat is cleared (`seat.player = ""`) so the player can rejoin with their seat token
- Broadcasts updated player list
- Deletes user and connection from state (the message queue and retry state are left in place)

**Heartbeat (`StartServer.js`):**
- Every 30 s (`HEARTBEAT_INTERVAL_MS`, or `heartbeatMs` passed to `startServer`) the server pings every client; browsers answer pings automatically
- A connection that has not answered the previous ping is terminated, which runs `handleClose`. So a connection that died without a close frame (e.g. dropped by the network while idle) leaves its lobby or seat within about a minute instead of staying as a ghost player
- The pings also keep quiet connections from looking idle to the network

---

### Messaging.js — Reliable Message Delivery

Implements a reliable messaging layer with acknowledgment and retry logic.

**Message Queue System:**
- Each connection has its own FIFO queue
- Messages are processed every 200ms via interval
- Only one unacknowledged message allowed in flight per connection

**Delivery Flow:**
```
queueMessage() ──► Add token ──► Push to queue
                                      │
processMessageQueue() ◄───────────────┘
        │
        ▼
   No pending ack? ──► Encrypt ──► Send ──► Set ack token ──► Start retry timer
        │
        ▼
   Waiting for ack ──► Skip (will retry)
```

**Retry Mechanism:**
- `MAX_RETRIES`: 5 attempts
- `RETRY_DELAY`: 2000ms between attempts
- On max retries: drops message, clears ack state, processes next
- On successful ack: clears timer, shifts queue, processes next

**Message Token:**
Each message gets a UUID token (`ackToken`) added before sending. The client must echo this token back in an `Ack` message.

---

### Broadcasts.js — State Synchronization

Pushes state updates to connected players.

**Broadcast Functions:**

| Function | Trigger | Recipients | Content |
|----------|---------|------------|---------|
| `broadcastUserlist` | Player joins/leaves, and at least every 20 s in an open lobby (see `checkDraftStatus`) | All connected players in draft | `type: "Playerlist"`, UUID → username map, `hasNPC` flag. Sets `draft.lastUserlistAt` |
| `broadcastLobbies` | 2-second interval | Users browsing lobbies | `type: "Drafts"`: token, player count and max players of every draft in `Setup Complete` (other drafts appear as `null`) |
| `broadcastDraftStatus` | State transitions | All human players in draft | Status type (`"Start Draft"`, `"Post Draft"`, `"End Draft"`) |
| `broadcastDraftState` | 500ms interval during draft | All human players in draft | `type: "DraftState"`: player's state (see `extractDraftState`) and queues |

**Deduplication & Throttling:**
- `broadcastDraftState` compares current state against `draftStates[uuid]` and `broadcastedQueues[token]`
- Skips broadcast if state unchanged AND less than 10 seconds since last broadcast
- Forces broadcast after 10 seconds regardless of changes (heartbeat)

**Queue Extraction:**
The `extractQueues()` function builds a summary of each player's status:
```javascript
{
  username: "Player1",
  seat: 0,
  queue: 2,    // Packs waiting
  hand: 1      // Currently holding a pack (0 or 1)
}
```

---

### DraftSetup.js — Lobby and Draft Initialization

Handles the setup phase from lobby creation through draft start.

**`createLobby(data, uuid)`**
1. Validates user isn't already in a draft (`users[uuid].token === ""`)
2. Calls `getDraft()` (`DataBaseCommunications.js`), which calls the Flask API with:
   - `player_count`, `token`, `commander_pack_included`
   - `number_of_rounds`, ratio settings (multi, generic, colorless, land)
3. Sends `Setup OK` or `Setup Failed` back to the creator
4. On success:
   - `getDraft()` has stored the draft in `drafts` state, with `partner_rules` (0, 1 or 2) from the request
   - Sets `allow_npc_only` from the request
   - Broadcasts player list
   - Starts 5-second status check interval

**`joinLobby(data, uuid)`**
- Validates: draft exists and is still in `Setup Complete` (otherwise `Draft Already Started`)
- If the user is already in the lobby, just resends the player list
- Removes stale entries of the same browser tab (`evictStaleEntries`, below), then checks that the lobby is not full
- Adds user to draft's player list
- Clears user's lobby browsing flag
- Broadcasts updated player list

**`startDraft(data)`**
1. Sets draft state to `'drafting'`
2. Broadcasts "Start Draft" status
3. Shuffles player order
4. Initializes pick tracking arrays and sets `last_round` to the highest key in `rounds`
5. Assigns players to seats (seat0, seat1, ...)
6. Links seat references to user objects and sets `seat.number`, empty `commanders` and `playerTags`
7. Runs `checkDraftStatus` once, clears setup interval, starts 500ms interval that runs `checkDraftStatus` and `broadcastDraftState`

**`evictStaleEntries(draft, uuid)`**
- A reloaded or reconnected tab comes back on a new connection (new uuid) with the same `clientId`. If the server hasn't noticed that the old connection died, the old entry is still in the draft
- Removes every other human player with the same `clientId` from the draft, frees their seat if they hold it, detaches them (`token = ""`, no seat) so their `handleClose` doesn't touch the draft, and closes their connection with code `4000` ("Replaced by a newer connection"). The frontend does not reconnect after code 4000
- Does nothing for clients that send no `clientId`

**`rejoinDraft(data, uuid)`**
- Runs `evictStaleEntries` first, so a seat still held by the same tab's dead connection is free again
- Looks for the seat whose token matches `data.seat` and that is empty (`seat.player === ""`)
- If there is none (wrong token, or someone holds the seat), replies `{ status: 'No Draft' }` and does not add the user to the draft
- Otherwise links the seat to the user and adds the user to the draft's player list
- If in deckbuilding phase, sends `Deckbuilding` and the current card state

---

### DataBaseCommunications.js — Flask API Client

Uses `axios` with the base URL from `FLASK_URL`.

**`getDraft(token, player_count, uuid, commander_packs_included, normal_rounds, multi_ratio, generic_ratio, colorless_ratio, land_ratio, partner_rules)`**
- Calls `GET {FLASK_URL}/{player_count}/{token}/{commander_packs_included}/{normal_rounds}/{multi_ratio}/{generic_ratio}/{colorless_ratio}/{land_ratio}`
- On `Setup Complete`, creates the draft object in `drafts` (see Data Structures) and returns `{ status: "Setup OK" }`
- On `Setup Failed`, resets the user's token and returns `{ status: "Setup Failed", errors }`
- If the HTTP call itself fails (e.g. Flask returns 400), logs the error and returns `undefined`

**`sendDraftData(data)`**
- Posts the output of `parseDraftData()` to `{FLASK_URL}/draftdata`; the message handler does not wait for it
- If Flask can't be reached or answers 502/503/504 (Flask answers 503 when the database is down, e.g. while Postgres restarts), it tries again after 5, 10, 20, 30 and 60 seconds (`draftDataRetry.delaysMs`), about 2 minutes in total
- Other errors (e.g. a 500) are not retried, since the rows may already be partly stored and a retry could store them twice
- Resolves to `true` once Flask has the data, or `false` when it gives up; it then logs the full payload (`Unsent draft data: ...`) so the draft can be stored by hand

---

### DraftDataParser.js — Draft Results

**`parseDraftData(draft, draftDataDecision)`**
- Builds `{ packs, pools, draftDataDecision }` for the Flask `/draftdata` endpoint
- `packs` is `draft.picked_packs` (pick order of each emptied pack)
- `pools` has one entry per player: username, seat token, draft token and the card IDs of their commanders, main and side

---

### DraftFunctions.js — Pick Processing

Core draft mechanics for card selection and pack passing.

**`handlePick(data, draft, userSeat, uuid)`**

Main pick handler:
1. Shuffles pack (prevents position-based inference from timing)
2. Finds selected card in pack
3. If `data.tags` is non-empty, adds the tags to the card and to the seat's `playerTags`
4. Calls `pickCard()` to move card to zone
5. Calls `updateDraftPicks()` to record pick
6. Checks for Canal Dredger (card ID 1887) special handling
7. Calls `passPackToNextPlayer()` (even if the card wasn't found)

**`pickCard(zone, cardToAdd, userSeat)`**
- Adds card to specified zone (`main` or `side`)
- Removes card from pack at hand

**`updateDraftPicks(draft, pickedCard, userSeat)`**
- Records pick in `draft.picks` or `draft.commanderpicks` (round 0)
- Pick object includes card ID and pick number (position in pack)
- NPC picks recorded as ID 0 (not tracked for stats)
- When pack is emptied, records full pick order in `draft.picked_packs`

**`passPackToNextPlayer(draft, userSeat)`**
- Calculates next seat based on `draft.direction` (+1 or -1)
- Adds pack to next player's queue
- Clears current player's pack at hand

**`giveLastCard(draft, pack)`**

Special function for Canal Dredger ability:
- Finds seat with Canal Dredger token
- Adds remaining pack to that seat's queue

**`sendCards(uuid, userSeat)`**
- Sends current deck state (`type: "Picked Cards"`: commanders, main, side, playerTags) to player
- Used for reconnection and deckbuilding phase

**`tagCards(data, userSeat)`**
- Adds each tag in `data.tags` to every card in `data.cards` (IDs, searched in main, side and commanders)
- Adds the tags to the seat's `playerTags`

**`removeTag(data, userSeat)`**
- Removes `data.tag` from the card with ID `data.card`

**`exportDraft(draft, uuid)`**
- Sends `{ type: "Exported Draft", draft }` with the full draft object (all seats and all packs) to the requester; the frontend downloads it as `draft-export.json`

---

### DraftState.js — State Extraction

Prepares draft state for broadcasting.

**`extractDraftState(draft, player)`**

Returns player-specific view:
```javascript
{
  round: 2,
  seat: "abc123",           // Seat token for reconnection
  packAtHand: [...cards],   // Current pack contents
  commanders: [...cards],
  main: [...cards],
  side: [...cards],
  canalDredger: "true",     // Whether this player passes last cards to Dredger
  playerTags: [...strings], // Tags this player has created
  partnerRules: 0           // Partner rule chosen for the draft (0, 1 or 2)
}
```

**`extractQueues(draft)`**

Returns array of player statuses sorted by seat number (see Broadcasts section).

**`handleCanalDredger(draft, uuid)`**

When Canal Dredger is picked:
1. Finds picker's seat
2. Marks that seat's token as `draft.canalDredger`
3. Sets `canalDredger` flag on all other seats to `"true"`
4. Picker's own flag stays `"false"` (doesn't give cards to self)

---

### DraftStatus.js — Draft Lifecycle Management

Monitors draft progress and handles state transitions.

**`checkDraftStatus(draft)`**

Called every 5 seconds while in the lobby and every 500ms during an active draft. "Can run" means there is at least one human player, or the draft has `allow_npc_only` set.

| Condition | Action |
|-----------|--------|
| Drafting + can run + round not complete | Deal packs from queues to hands |
| Drafting + can run + round complete | Advance to next round |
| Drafting + can run + all rounds complete | Set state to `deckbuilding`, broadcast "Post Draft". The interval keeps running so `DraftState` broadcasts (at least every 10 s) keep idle deckbuilding connections alive; it is cleared by the "no humans" row below once everyone has left, and `rejoinDraft` restarts it when a player comes back |
| Drafting + no human players + NPC-only not allowed | Mark as `disconnected`, clear intervals |
| State is `done` | Clear intervals, broadcast "End Draft" (nothing in the code sets `done` at the moment) |
| Setup Complete + no humans | Delete lobby |
| Setup Complete + player list last sent 20 s ago or more (`LOBBY_REFRESH_MS`) | Resend the player list. Keeps waiting players' connections busy and corrects a list that missed an update |
| Any other state with no humans | Clear intervals |

**`goToNextRound(draft)`**
- Increments round counter
- Reverses pack direction (snake draft)
- Deals new packs from `draft.rounds[round]` to each seat's queue

**`dealPacks(draft)`**

Moves packs from queue to hand:
- For each seat with empty hand and non-empty queue
- Shifts first pack from queue to `packAtHand`

**`clearNPCIntervals(draft)`**
- Cleans up NPC processing intervals when draft ends or disconnects

---

### DeckManagement.js — Post-Pick Card Organization

Handles card movement within a player's pool.

**`setCommander(data, userSeat)`**
- Finds card by ID in main or side
- Moves to `commanders` array
- Removes from original zone

**`removeCommander(data, userSeat)`**
- Moves card from commanders to specified zone (`main` or `side`)
- Uses `data.zone` to determine destination

**`moveCards(data, userSeat)`**
- Bulk move operation
- Iterates through `data.cards` array
- Moves each from `data.from` zone to `data.to` zone
- Checks for duplicates before adding

---

### encryption.js — Message Encryption

Simple XOR cipher for WebSocket message obfuscation.

**`encrypt(text, key)`**
1. Encode text to bytes
2. Extend key to match text length (repeat + truncate)
3. XOR each byte with corresponding key byte
4. Return base64-encoded result

**`decrypt(base64, key)`**
1. Decode base64 to byte array
2. Extend key to match length
3. XOR each byte with key byte
4. Return decoded string

**Wire format:** the client sends the encrypted base64 string as the raw WebSocket message. The server wraps its encrypted payload in JSON: `{"message": "<base64>"}`.

**Note:** This is obfuscation, not security. The shared key is stored in environment variables and provides minimal protection against casual inspection.

---

## Data Structures

### Draft Object
```javascript
{
  token: "ab12",               // 4-character token generated by the frontend
  state: "drafting",           // "Setup Complete" | "drafting" | "deckbuilding" | "done" | "disconnected"
  player_count: 4,
  players: [...userObjects],
  partner_rules: 0,            // 0 | 1 | 2, see AI.md / Frontend docs
  allow_npc_only: false,       // Draft may run without human players
  table: {
    seat0: { token, player, queue, packAtHand, main, side, commanders, number,
             tags, playerTags, canalDredger },
    seat1: { ... },
    ...
  },
  rounds: {
    0: { pack0: {...}, pack1: {...}, ... },  // Commander packs
    1: { pack0: {...}, pack1: {...}, ... },  // Round 1
    ...
  },
  round: 1,                    // Starts at -1 with commander packs, 0 without; the first round change moves to 0 or 1
  last_round: 8,
  direction: 1,                // 1 = left, -1 = right; flips every round
  picks: [],                   // Pick records for stats
  commanderpicks: [],
  picked_packs: [],            // Complete pack pick orders
  canalDredger: null           // Seat token of Canal Dredger holder
}
```

### User Object
```javascript
{
  uuid: "connection-uuid",
  username: "PlayerName",
  token: "draft-abc123",       // Current draft token
  seat: { ... },               // Reference to seat in draft table
  draftSelection: false,       // Browsing lobbies flag
  isNPC: false                 // AI drafter flag
}
```

NPC seats also carry AI-only fields such as `tags`, `game_plans`, `past_game_plans`, `analysis_summary` and `write_up`; see [AI.md](./AI.md).

### Pack Object
```javascript
{
  cards: [
    { id: 1323, name: "Card Name", ... },
    ...
  ],
  picks: [123, 456, ...]       // Card IDs in pick order
}
```

---

## Intervals and Timers

| Interval | Frequency | Purpose |
|----------|-----------|---------|
| Lobby broadcasts | 2000ms | Push available drafts to browsing users |
| Message queue processing | 200ms | Process pending messages per connection |
| Draft status check (setup) | 5000ms | Monitor lobby state |
| Draft status check (active) | 500ms | Advance rounds, deal packs, broadcast state |
| NPC processing | 200ms | Trigger AI picks (managed by NPC module) |

---

## Environment Variables

| Variable | Purpose |
|----------|---------|
| `FLASK_URL` | Base URL of the Flask API (`http://localhost:5002` in the ACI) |
| `MY_ENCRYPTION` | Shared key for XOR message encryption |
| `MODEL` | Azure OpenAI deployment name (for NPCs) |
| `ENDPOINT_*` / `KEY_*` | Regional LLM endpoint credentials (`FRANCE`, `GERMANY`, `ITALY`, `POLAND`, `SWEDEN`, `SPAIN`, `SWISS`) |

---

## Notes

- All state is ephemeral — server restart loses active drafts
- NPCs use the same seat structure as humans, making them interchangeable from the draft engine's perspective
- The 500ms draft check interval balances responsiveness with CPU usage
- Message acknowledgment prevents lost picks due to network issues
- Pack shuffling before picks prevents timing-based information leakage
- Canal Dredger is a special MTG card (ID 1887) that receives the last card from each pack
- NPC behaviour (`NPC.js`, `NPCResults.js`, `AI/`) is documented in [AI.md](./AI.md)
- Integration tests run the real server over WebSockets with a fake Flask API and mocked AI calls (`npm test` in `Server/`, see `Server/tests/README.md`). CI runs them on every pull request, along with ESLint (`npm run lint`, which fails on any warning; config in `Server/eslint.config.js`)