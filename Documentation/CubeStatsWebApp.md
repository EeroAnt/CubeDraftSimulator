# CubeStats WebApp

## Purpose
A companion interface to explore data from the custom Magic: The Gathering cube draft system. The CubeStats WebApp provides analytics on card usage, pick behavior, and cube balance. Its primary use is to assist with cube tuning, card evaluation, and ongoing design decisions based on draft data.

## Accessed by
- Users navigating to the CubeStats web interface
- On page load the app calls its own backend (`/api/data` and `/api/achievements`), which fetches the latest `data.json` and `achievementsData.json` from this repository's `main` branch on GitHub

## Frontend Stack
- Built with **React** 19 and Vite
- Uses **Recharts** for charting (`BarChart`, `PieChart`, etc.)
- Styled with **Tailwind CSS**
- Navigation and view switching are handled via local state (`mode`) — no client-side routing or URLs

## Folder Structure Highlights
- `src/components/`: Shared UI components, charts, buttons, filters, navbar
- `src/components/Views/`: Contains the main views, conditionally rendered based on `mode`:
  - `Overview`
  - `ColorId` (Color Identity)
  - `DraftPool`
  - `Commander`
  - `AllCards`
  - `Achievements`
  - `CardView` and `Home`

## Hosting & Deployment
- Hosted on an Azure Web App (Free tier, F1, Node 20), managed by Terraform (`terraform/apps/stats`)
- Built frontend output (`dist/`) is served by a small Express backend (`CubeStats/CubeStatsBack/server.js`)
- Backend endpoints:
  - `GET /api/data` — fetches `DATA_URL` (raw `data.json` on GitHub) and returns it
  - `GET /api/achievements` — fetches `ACHIEVEMENTS_URL` (raw `achievementsData.json` on GitHub) and returns it
  - Everything else serves `dist/index.html`
- `DATA_URL` and `ACHIEVEMENTS_URL` are app settings set by Terraform
- No frontend rebuild is required when the JSON files are updated — the backend fetches the most recent version on every request

## Update Workflow for data
1. Run `update_stats_data.ps1`, which runs the ETL script to generate a new `data.json` and commits and pushes it
2. On next app refresh, the backend fetches the fresh data and serves it to the React frontend

Achievements are edited by hand in `CubeStats/CubeStatsData/achievementsData.json` and pushed with `update_achievements.ps1`.

## Main Features

### Overview
- Shows average pick rates across color identities and draft pools
- Visualizes multicolor breakdowns to assess cube balance

### Color Identity View
- Groups cards by their color identity (single, two, or three-color)
- Displays both bottom 20 and top 20 cards by average pick rate after applying filters (e.g., mana value).
- Helps identify underused cards (bottom 20) and evaluate consistently high picks (top 20).
- Designed to highlight the extremes — useful for cube tuning, card swaps, or understanding player behavior.

### Draft Pool View
- Displays cards grouped by draft pool (`Red`, `Blue`, `Multicolor`, `Colorless`, `Lands`)
- After filtering (e.g., by mana value), shows the bottom and top 20 cards by pick rate to surface performance outliers.
- Useful for balancing pool content and ensuring representation across color and archetype boundaries.

### Commanders
- View all commanders by color identity, with draft pick data where available
- Includes a breakdown of card type distributions from all colors allowed under each commander's identity — useful for evaluating archetype support

### All Cards
- Search and filter across the entire cube, regardless of draft data
- Useful for exploring support for specific playstyles, archetypes, or deck ideas
- Handy for verifying if a particular card exists in the cube, even if it hasn’t been drafted yet

### Achievements
- A hand-maintained bucket list of things worth pulling off with the cube (combo kills, alternate win conditions, silly challenges)
- Items are grouped by category; each has a title, optional note and sub-items, and can be marked as claimed

## Notes
- The app relies on `data.json` structure staying consistent — changes to the format should be mirrored in the frontend
- Designed to work seamlessly with the backend and ETL pipeline without live database access
- Text filters for **type** and **oracle text** fields support regular expressions (`RegExp`), allowing advanced pattern-based search
