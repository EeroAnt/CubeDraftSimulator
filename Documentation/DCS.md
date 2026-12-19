# Database Content Service (DCS)

## Purpose
Provides a command-line interface for maintaining the cube contents in the PostgreSQL database. Enables controlled editing of card data and commander configuration, ensuring consistency and preventing accidental corruption.

## Accessed by
- Local administrators via terminal (`run_manager.ps1` in the repo root starts it)
- Connects directly to the PostgreSQL database through `SharedDBConnection/database_connection.py` (credentials from a local `.env`)

## Features & Modules

### 1. Add Cards to the Database
- Offers a sub-interface with options to add a single card or multiple cards.
- **Single card mode:**  
  - Prompts for a card name.
  - Queries the [Scryfall API](https://scryfall.com/docs/api) to fetch card data.
  - If a unique match is found and the card is not already in the database, it's added.
- **Multiple cards mode:**  
  - Reads a `.txt` file containing card names.
  - Performs the same process with rate limiting to respect API guidelines.

### 2. Search for Cards in the Database
- Allows searching by:
  - Card type
  - Oracle text
  - Card name (exact or partial match)
- If the result set contains fewer than 100 cards, prints a formatted list of names.

### 3. Remove Cards from the Database
 - Supports both single and bulk deletion modes.
 - Single mode:
   - Prompts for a card_id.
   - Deletes the card entry from the database if it exists.
 - Bulk mode:
   - Accepts a `.txt` file containing a list of card_ids.
   - Iterates through the list and deletes each valid entry.

Designed to prevent accidental deletions by requiring exact `card_id`s and disallowing partial matches or names.

### 4. Manage Commanders
- Adds or removes entries in the `commanders` table by linking existing `card_id`s.
- Ensures only cards already in the database can be selected as commanders.

### 5. Change Draft Pool of a Card
- Updates a card’s pool assignment to control how it is distributed across draft packs.
- Pools include color categories, multicolor, lands, and colorless.

### 6. Print Cube Contents
 - Exports a Markdown file named `cube.md` (in the folder the manager runs from) listing all cards currently in the cube:
   - Commanders — fetched from the commanders table via a join with the cards table, ordered alphabetically.
   - Other cards — all active cards not flagged as commanders, ordered by draft_pool and name.

 - Output format: a `###` heading per section (`Commanders`, then one per draft pool with a readable name such as `Multicolor` or `Red`) and one `- Card Name` bullet per card.

 - The resulting file serves multiple purposes:
   - Quick reference for play
   - Cube export for review
   - Inventory management for the physical cube

 - The output order mirrors the way the physical cube is stored, ensuring a one-to-one match between digital and physical organization.

### 7. Inspect Cube Contents
 - Provides a quick, console-based statistical overview of the cube’s composition.
 - Useful for spot-checking balance between pools, color identity distribution, and commander availability — even though more detailed analysis is available in the CubeStats web app.

The following summaries are printed to the terminal:

 - Draft Pool Sizes
   - Counts how many cards are assigned to each draft_pool (e.g., Red, Green, Multicolor, etc.).
   - Outputs pool names using readable labels (e.g., "Multicolor" instead of "M"), ordered by descending size.

 - Multicolor Breakdown
   - Shows the distribution of color_identity values within the multicolor pool.
   - Helps track how evenly colors are represented across multicolored cards.

 - Commander Overview
   - Prints the total number of commanders.
   - Outputs color identity distribution across the commander pool, grouped and sorted by count.

This feature is primarily intended for local maintenance and sanity-checks, especially before running drafts or making bulk edits.

### 8. Print a Draft
 - Lists recorded drafts (`draft_id` and the usernames that took part), read from the `drafts` table.
 - Writes the cards of a chosen draft to `draft_<draft_id>.txt`: commanders first, then the other cards ordered by `draft_pool` and name, each with the username of the player who drafted it.
 - Useful for sorting a physical cube after a draft played with the app.

#### One player's pool
Option 3 in the "Print a draft" menu asks for a draft ID, lists the players in that draft, and asks for a username (a difference in upper/lower case is forgiven). It prints the names of every card that player drafted, commanders included, one per line and sorted by name, and writes the same list to `pool_<draft_id>_<username>.txt` (UTF-8; characters Windows does not allow in file names become `_`). The list has no pools or counts, so it can be pasted straight into Cockatrice or a similar service. Tests: `Flask_server/Tests/player_pool_test.py`.

#### Extra packs
After choosing the draft, the manager asks how many extra packs to make (Enter or 0 for none), for another round or two of drafting after some games. The packs are pulled from the cube at the same time as the drafted cards.

 - Only active cards that are **not** in the chosen draft are used.
 - It prints how many cards each pool has left, then asks for the same ratios as the draft setup in the app (multicolor, each color, colorless, land; defaults 3 / 2 / 3 / 2). They must add up to at least 15, and the color ratio must be at least 1.
 - The packs are built the same way as a draft's normal packs: the manager calls the draft setup's own `create_normal_packs` (`Flask_server/src/operations/draft/packs.py`). Structured packs are filled from each pool by the ratios, cut down to 15, and the cut cards are shuffled into the remaining packs. There are no commander packs, so commanders not used in the draft go into the packs with the rest of their draft pool. The commanders table holds curated multicolor legends, so in practice they join the multicolor pool.
 - Before building, it runs the draft setup's size checks (`check_cube_size`) against the cards left. If a pool is too small it lists every pool that ran dry, how many cards it needs, how many are left and how many it is short by, then asks again (the previous answers are kept as defaults).
 - The extra packs are woven into `draft_<draft_id>.txt` in the same order as the drafted cards, with `Pack 1`, `Pack 2`, ... in place of a username. Nothing is written to the database.
 - Code: `Database_Content_Service/operations/extra_packs.py`; tests: `Flask_server/Tests/extra_packs_test.py` (they run with the Flask integration tests, against the same throwaway database).

## Notes
- The service is modular and interactive — all actions are performed via numbered menu selections in the CLI.
- Relies on PostgreSQL’s integrity constraints to prevent invalid state changes.
- Designed to minimize direct SQL use by wrapping all actions in Python logic and user prompts.

