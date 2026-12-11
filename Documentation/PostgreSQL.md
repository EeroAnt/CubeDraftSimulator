# PostgreSQL Database

## Purpose:
  Stores all core application data: cards, commanders, picks, draft results

### Accessed by:

 - Flask API, from the Azure Container Instance
 - Database Content Service for maintaining cube contents
 - CubeStatsData ETL for extracting and transforming data for analytics

### Location:
Hosted on a cloud PostgreSQL instance. <!-- TODO: name the hosting provider -->

Earlier the database ran in Azure, and later on a local Windows desktop reached through an SSH tunnel. Neither setup is in use anymore.

### Connection:
All services connect directly using the `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` environment variables:

 - Flask API: `Flask_server/src/operations/database/db.py`. SSL mode comes from `DB_SSLMODE` and defaults to `require`; only the integration tests set it (to `disable`, for a local throwaway Postgres). In production the variables are set on the ACI by Terraform.
 - Database Content Service and CubeStatsData ETL: the shared helper `SharedDBConnection/database_connection.py`, which reads a local `.env` file.

Each Flask request opens its own connection and closes it when done.

### Schema overview:

 - `cards`: Central reference table. Contains card metadata (name, color identity, type, draft pool, etc.).
 - `commanders`: Stores commander options by referencing card_ids from the cards table.
 - `picked_packs`: Each row represents a pack picked during a draft. It includes an id and 15 columns (pick1 to pick15) storing card_ids in the order they were picked.
 - `picked_commander_packs`: Similar to picked_packs, but for 5-card commander packs (pick1 to pick5).
 - `drafts`: Records draft outcomes with columns `draft_id` (draft token), `card_id`, `seat` (seat token) and `username`. This table is also used to generate sorted card lists for traditional (physical) play.

The full schema is in `schema.sql` in the repository root (a `pg_dump --schema-only` of the real database), which is the source of truth. `Flask_server/src/operations/database/queries/table_generation_queries.py` also has `CREATE TABLE` statements for `drafts`, `picked_packs` and `picked_commander_packs`; `Flask_server/Tests/table_generation_test.py` checks that they match `schema.sql`.

The Flask integration tests build a throwaway database from `schema.sql` with made-up seed data; see [FlaskAPI.md](./FlaskAPI.md#testing). They never connect to the real database.

### Security & Access Control:

 - Password authentication; credentials are kept in environment variables and never committed
 - The Flask API requires an SSL connection (`DB_SSLMODE` defaults to `require`)
 - Plan to add a lower-privilege user for ETL reads

### Notes:

 - Backups are done periodically via pg_dump and restored using pg_restore
 - ETL processes rely on this schema remaining consistent—any schema changes should be reflected in the ETL logic
