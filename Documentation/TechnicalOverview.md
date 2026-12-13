# MTG Draft Application - Technical Documentation

## System Overview

```mermaid
graph TD

    subgraph GitHub repository
        DraftData(data.json)
        Achievements(achievementsData.json)
    end

    subgraph Azure WebApp
        CubeStats[CubeStats]
        CubeStats -- fetch raw file --> DraftData
        CubeStats -- fetch raw file --> Achievements
    end

    subgraph Cloud PostgreSQL host
        DB((PostgreSQL Database))
    end

    subgraph Local Machine
        DCS[(Database Content Service)]
        CubeStatsData[(CubeStatsData ETL)]
        DCS -- read/write --> DB
        CubeStatsData -- read --> DB
        CubeStatsData -- commit & push --> DraftData
    end

    subgraph Azure Container Instance
        React[React Frontend]
        Node[(Node.js Backend)]
        FlaskAPI[(Flask API)]
        
        React <-- WebSocket --> Node
        Node -- HTTP --> FlaskAPI
        FlaskAPI -- SSL connection --> DB
    end

 ```

## Development context

This project serves as my first larger-scale independent build, and the architecture reflects a balance between exploring new technologies and leveraging tools I’m already comfortable with. Rather than optimizing for large-scale efficiency, decisions were made with learning and practicality in mind. For example, the database has moved several times: it started in Azure, was moved to a PostgreSQL instance on a local desktop (reached through an SSH tunnel) because of post-trial costs, and now runs on a cloud-hosted PostgreSQL instance that all services connect to directly. Given the low likelihood of wider use, suboptimal but stable solutions are perfectly acceptable — at least for now.

## Resource Management & CI/CD

### Infrastructure as Code

Infrastructure is managed with Terraform, organized as follows:
```
terraform/
├── apps/
│   ├── simulator/    # ACI container group
│   └── stats/        # Statistics webapp
├── bootstrap/        # AI foundries
└── modules/
    ├── AI/
    ├── DraftApp/
    └── statisticsWebApp/
```

Terraform is run locally and manages:
- Azure Container Instance (container config, resource allocation, networking)
- Azure Web App (stats webapp)
- AI Foundry services (7 regional deployments, each serving a `gpt-4.1-mini` deployment named `draft-model`)

Environment variables and secrets are injected via Terraform from local `.tfvars` files (not committed). AI foundry endpoints and keys are pulled dynamically using data sources.

### CI (tests)

`.github/workflows/tests.yml` runs on every pull request (whatever the target branch, so PRs into both `main` and `release` run it) and by hand (`workflow_dispatch`). It has no push trigger: `main` and `release` only change through pull requests, and branch protection requires PR branches to be up to date, so a merge has already been tested. It has three jobs, and all of them should be required checks for merging into `main` (set in the repository's branch protection or ruleset for `main`):

| Job (check name) | What it runs |
|---|---|
| `Flask integration tests` | `python -m pytest Tests` in `Flask_server/` on Python 3.10, against a throwaway `postgres:18-alpine` service container. The tests build their database from `schema.sql` with made-up seed data. `TEST_DB_REQUIRED=1` makes them fail, not skip, if Postgres is unreachable. |
| `Server integration tests` | `npm ci && npm test` in `Server/` on Node 22 (Vitest 5 needs Node 22.12+; the server image itself still runs Node 20). Flask is faked and AI calls are mocked. |
| `Lint` | `npm ci && npm run lint` in `Server/` and then in `Simulator/`, on Node 22. Both lint scripts fail on any warning (`--max-warnings 0`). The frontend step runs even if the server step fails. |

The workflow uses no secrets and never touches the production database or AI endpoints. The frontend (`Simulator/`) has no tests yet; CI only lints it.

### CD Pipeline

The draft simulator has a GitHub Actions pipeline (`.github/workflows/deploy_prod.yml`) that triggers on pushes to the `release` branch when changes occur in:
- `Server/`, `Simulator/`, `Flask_server/`
- `Simu_Dockerfile`, `Server_Dockerfile`, `Flask_Dockerfile`, `docker-compose.yml`, `deploy-aci.yaml`
- `.github/workflows/deploy_prod.yml` itself

The pipeline:
1. Logs in to Azure Container Registry (`cubecontainers.azurecr.io`)
2. Builds Docker images via `docker compose build`
3. Pushes images to the registry via `docker compose push`

The pipeline does not restart the Azure Container Instance. The ACI runs the `:latest` images, so new images go live the next time the container group is restarted or recreated (e.g. via Terraform).

Frontend build args (`VITE_*` variables) are injected at build time: `VITE_MY_ENCRYPTION` comes from GitHub Secrets, while `VITE_REACT_APP_WS_URL` is set directly in the workflow file. Backend/Flask environment variables are managed by Terraform, not the pipeline.

### Secrets Management

| Component | Secrets Source |
|-----------|----------------|
| Frontend (build time) | GitHub Secrets / workflow env → Docker build args |
| Backend & Flask (runtime) | Terraform → ACI env vars |
| AI Foundry keys | Terraform data sources (dynamic) |
| ACR credentials | Terraform data sources (dynamic) |

## Components

Details on each component from the system diagram:

| Component | Description | 
|----------|----------|
| [PostgreSQL Database](./PostgreSQL.md)  | 	Cloud-hosted PostgreSQL storing all data  |
| [Database Content Service](./DCS.md)  | For maintaining contents of the cube  |
| [CubeStatsData ETL](./CubeStatsETL.md) | Builds JSON stats from the DB |
| [CubeStats WebApp](./CubeStatsWebApp.md) | Loads JSON stats from the GitHub repository |
| [Flask API](./FlaskAPI.md) |	DB middleware for the draft app |
| [AI drafter Agents](./AI.md) | LLM-powered NPCs that draft, analyze, and build game plans |
| [Node.js Backend](./Backend.md) | Backend logic + WebSocket manager for Draft App |
| [React Frontend](FrontEnd.md) | Draft UI (views are detailed in [Frontend_Views.md](./Frontend_Views.md)) |
