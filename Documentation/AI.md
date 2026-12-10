# LLM-Based NPC Drafters

## Purpose
Provides AI-powered opponents for the MTG Commander Cube draft when human players are unavailable. NPCs use an LLM backend to make strategic picks, analyze their card pools, build game plans, and generate post-draft write-ups — simulating a thoughtful human drafter.

## Accessed by
- Draft hosts via the lobby interface (add/remove NPC buttons, and the "No human players (simulation)" option)
- The Node.js backend, which manages NPC lifecycle and triggers LLM calls

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     NPC Lifecycle                           │
├─────────────────────────────────────────────────────────────┤
│  addNPC() ──► 200ms interval ──► processNPC() loop          │
│                                    │                        │
│                ┌───────────────────┼───────────────┐        │
│                ▼                   ▼               ▼        │
│          Has cards?           No cards?      Deckbuilding?  │
│                │                   │               │        │
│                ▼                   ▼               ▼        │
│           NPCPick()         analyzePool()    createWriteUp()│
│                │                   │               │        │
│                ▼                   ▼               ▼        │
│         pickCardWithLLM    analyzePoolWithLLM   cleanup     │
│                                    │                        │
│                          ┌─────────┴─────────┐              │
│                          ▼                   ▼              │
│                      Tool calls          Summary            │
│                   (tag, game plan)     (for picker)         │
└─────────────────────────────────────────────────────────────┘
```

## Core Components

### NPC.js — Lifecycle Management

Handles NPC creation, removal, and the main processing loop.

**Key Functions:**

- `addNPC(draft)` — Assigns a random name from a predefined pool of 8, uses `name + draft token` as its UUID, and starts the 200ms processing interval.
- `removeNPC(draft)` — Removes the first NPC in the player list, clears its interval and removes its state. (It would also abort `state.currentAnalysis`, but nothing sets that field, so in-flight LLM calls are not cancelled.)
- `replaceSeatWithNPC(draft, seat)` — When a human disconnects mid-draft in a draft created with `allow_npc_only`, a new NPC takes over their seat and keeps drafting.
- `processNPC(npcUUID, draft)` — Main tick function that routes to picking, analysis, or write-up generation based on draft state.

**NPC State Flags:**
- `isPicking` — Currently making a pick (prevents overlapping calls)
- `isAnalyzing` — Currently running pool analysis
- `analysisComplete` — Analysis finished, waiting for next pack
- `hasCardsToPickFrom` — Pack is available; when set during analysis, allows one final iteration but signals the LLM to produce a summary for the picker rather than making more tool calls
- `reassess_game_plans` — Triggers deeper strategic evaluation at pack boundaries (when `(main.length - 5) % 15 === 0`)
- `packsRemaining` — `last_round - round`, passed to the analyzer

### LLMCalls.js — LLM Interaction Layer

Bridges the NPC logic and the LLM backend.

- `pickCardWithLLM(pickData)` — Sends pack contents and game plan context to the LLM. Returns a card ID, reasoning, and optional tags.
- `analyzePoolWithLLM(seat, npcUUID, partnerRule)` — Runs an iterative analysis loop (up to 5 calls) where the LLM can make tool calls to tag cards, create game plans, and refine strategy before returning a summary.

### Caller.js — API Communication

Manages the actual LLM API calls with retry logic and structured output parsing.

- Uses **Zod schemas** for type-safe response parsing (`Pick`, `Analysis`, `ToolCall`)
- Uses the Azure OpenAI **Responses API** (`client.responses.parse`, API version `2025-03-01-preview`)
- Output token limits: 200 for picks, 2000 for analysis
- Implements **rate limit handling**: up to 5 attempts, waiting the number of seconds given in the error message (60 s if none)
- Includes a **30-second timeout** per call to prevent hangs
- `createWriteUp(seat, npcUUID)` — Generates a post-draft summary as free text (`client.responses.create`, 3-minute timeout for longer output)

### Client.js — Load Balancing

Rotates through multiple Azure OpenAI endpoints to distribute rate limits.

- Seven regional endpoints (France, Germany, Italy, Poland, Sweden, Spain, Switzerland)
- Round-robin selection via `nextClientIndex()`
- Each call uses a fresh client instance
- Each region is an Azure AI Foundry account (`cubedraftAI-<region>`) created by Terraform, with a `gpt-4.1-mini` deployment named `draft-model`

### Tools.js — In-Draft Tool Execution

Executes tool calls returned by the analysis LLM.

**Available Tools:**

| Tool | Purpose |
|------|---------|
| `tag_cards` | Apply functional tags (removal, ramp, etc.) to cards |
| `add_game_plan` | Create a strategy around 1-2 commanders |
| `update_game_plan` | Modify tags or description of existing plan |
| `remove_game_plan` | Delete a plan (moved to `past_game_plans`) |
| `remove_tags_from_cards` | Clear tags for re-evaluation |

**Limits:**
- At most 3 active game plans; `add_game_plan` beyond that is rejected
- Game plans are keyed by commander name(s) joined with `" + "`

**Commander Validation (`checkCommanderLegality`):**
- 1 or 2 cards, each must be in the NPC's main pool and be a Legendary Creature
- Pairs are checked against the draft's partner rule (chosen by the host when creating the lobby):

| `partner_rules` | Rule |
|-----------------|------|
| 0 | Legends with at most 2 colors have partner; Gods can't partner |
| 1 | Non-God legends can partner as long as the combined identity is at most 4 colors |
| 2 | Every legend has partner |

- Computes combined color identity for valid pairs
- Invalid tool calls are returned as "bad calls" with a reason and fed back to the LLM on the next analysis call

**Commander intel for the analyzer (`Utils.js`):**
- `legends_in_pool` — every legendary creature in the pool, its colors, whether it's a God and whether a game plan already uses it
- `legal_partner_pairings` — every legal pair under the active partner rule, sorted by color count, flagged `already_a_game_plan` and `upgrades_single_plan` where relevant

The prompts tell the LLM to choose only from these lists instead of reasoning about partner rules itself.

## Prompt System

Prompts are stored as markdown files in `service/AI/prompts/` and loaded via `PromptReader.js`.

| Prompt | Purpose |
|--------|---------|
| `pick_a_card.md` | Instructions for making a single pick |
| `analyzer.md` | Pool analysis and game plan management (sent together with `tools.md`) |
| `tools.md` | Tool definitions, commander/pair selection guidance and usage guidelines |
| `writeup.md` | Post-draft summary generation |

`PromptReader.js` reads prompts relative to the working directory (`./service/AI/prompts/`), so the server must be started from the `Server/` folder.

The analyzer prompt includes stage-specific guidance (early/mid/late draft) and handles the `reassess_game_plans` flag for periodic strategic review.

## NPC Behavior

### Pick Phase
1. Check if pack has cards
2. If only one card remains, auto-pick it
3. Otherwise, call `pickCardWithLLM()` with:
   - Available cards in pack
   - Active game plans with color identities, card counts, curve, type and tag breakdowns
   - Tags already in use
   - Analysis summary (if available)
4. Apply any tags returned by the LLM
5. Fall back to random pick if LLM fails or picks a card that isn't in the pack
6. Picks go through the same `handlePick()` as human picks, but are recorded as card ID 0 so NPC picks don't affect pick statistics

### Analysis Phase
1. Triggered when no pack is available and analysis isn't complete
2. Runs up to 5 iterations of `analyzePoolWithLLM()`
3. Each iteration can make tool calls (tag cards, manage game plans)
4. Bad tool calls are collected and fed back for correction
5. Ends when `analysis_ready: true` or cards arrive (the call that sees waiting cards is told to finalize its summary)
6. Final summary stored on seat for picker context

### Write-Up Phase
1. Triggered when draft reaches `deckbuilding` state
2. Saves draft pool to file via `saveDraftPool()`
3. Generates write-up via `createWriteUp()`
4. Cleans up interval and state

## Fallback Behavior

The system degrades gracefully:
- **LLM timeout** — Falls back to random pick
- **Rate limiting** — Retries up to 5 times with parsed wait times
- **Invalid response** — Catches parse errors, uses random pick
- **Tool call failures** — Collects bad calls, reports back to LLM for correction

## Configuration

Environment variables required:
- `MODEL` — Azure OpenAI model deployment name
- `ENDPOINT_*` / `KEY_*` — Credentials for each regional endpoint (France, Germany, Italy, Poland, Sweden, Spain, Switzerland)

## Output Files

NPCs generate files in the `./drafts/` directory (relative to the server's working directory; `docker-compose-dev.yml` mounts it to `Server/drafts/`):
- `{npcUUID}.txt` — Final main-deck pool, one `draft_pool: card name` line per card, sorted by draft pool and name (via `saveDraftPool()` in `NPCResults.js`)
- `{npcUUID}_writeup.md` — Post-draft analysis (also stored on the seat as `write_up`)

In production these files live inside the container and are lost when it restarts.

## Notes
- NPCs use the same seat structure as human players, making them interchangeable from the draft engine's perspective
- `analyzePoolWithLLM` passes `state.reasoning` to the analyzer, but the NPC state stores the last pick reasoning as `latestReasoning`, so `latestReasoning` is never sent (known issue)
- No AI keys are available in development sandboxes; tests should mock `AI/Caller.js` / `AI/Client.js`
- The 200ms tick rate balances responsiveness with API call efficiency
- Game plan limit (3) prevents cognitive overload in the prompts while allowing strategic flexibility
- Tags are the primary mechanism for tracking synergies — the LLM is instructed to tag aggressively since game plan statistics depend on them