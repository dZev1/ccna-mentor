# ccna-mentor

Local study trainer for the Cisco CCNA 200-301 exam. Free software, no accounts, no cloud, and no AI.

Original study content in this repository is **CC0**. The code is MIT-licensed and the repository is public, so only original material or output from the included deterministic generators is committed.

## Features

- **Dashboard (`/`).** Shows your readiness score, exam countdown, weakest domains, and practice summary.
- **Show Outputs (`/show-outputs`).** Deterministic trainer for reading real Cisco IOS outputs (`show ip route`, `show spanning-tree`, `show interfaces trunk`, `show ip ospf neighbor`, `show access-lists`, `show mac address-table`, and mixed mode) with difficulty 1 to 5, evidence line highlighting, and per-command accuracy.
- **Subnetting (`/subnetting`).** Deterministic IPv4 and IPv6 drill generator covering network address, broadcast, usable host range, VLSM, route summarization, `/64` splitting, EUI-64, and link-local addresses.
- **Quiz (`/quiz`) and Mock Exam (`/exam`).** Domain-focused quizzes and timed mock exams scored on a 300 to 1000 scale weighted across the 6 official CCNA domains.
- **Errors (`/review`).** Error notebook grouping missed questions from quizzes, mock exams, and failed labs.
- **Labs (`/labs`).** In-browser NetSim simulator with an interactive topology map (pan and zoom), Cisco IOS CLI with `?` contextual help and `Tab` autocomplete, and semantic grading for configuration and connectivity (including IPv6 and OSPFv3).
- **Study Plan (`/plan`).** Adaptive daily schedule up to your exam date based on available study time and weak domains.
- **Content (`/content`) and Settings (`/settings`).** Topic notes, local question and card editor, CSV/TSV/Anki `.apkg` importer, and JSON backup/restore.
- **Bilingual UI (English and Spanish).** Switch the interface language from the top bar (`ES` / `EN`) or **Settings**. The built-in CC0 study notes and flashcards are currently written in Spanish; questions, generators, and NetSim labs are written in English.

## Requirements

- Node.js 22 or newer
- pnpm 11

## Local setup

```sh
pnpm install
pnpm db:setup
pnpm dev
```

`pnpm db:setup` runs SQLite migrations and seeds the built-in content. `pnpm dev` starts the API on `http://127.0.0.1:8787` and the web app on `http://localhost:5173` with `/api` proxied to the server.

To wipe the local database and rebuild it from scratch:

```sh
pnpm db:reset
```

## Docker deployment

The repository includes `Dockerfile` and `docker-compose.yml` to run the API and the production web build in a single container (tested for local servers and Raspberry Pi).

```sh
docker compose up -d --build
```

The app listens on `http://localhost:8787` (override with `CCNA_PORT`) and stores SQLite data in the `ccna_data` volume mounted at `/data`.

## Commands

| Command                 | Description                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `pnpm dev`              | Start API and web in parallel                                                      |
| `pnpm dev:server`       | Start only the API                                                                 |
| `pnpm dev:web`          | Start only the web client                                                          |
| `pnpm build`            | Build `@ccna/web` and `@ccna/server`                                               |
| `pnpm verify`           | Run full gate: content validation, typecheck, lint, format check, tests, and build |
| `pnpm validate:content` | Validate domains, topics, generators, questions, cards, and labs                   |
| `pnpm test`             | Run Vitest suites across packages                                                  |
| `pnpm typecheck`        | Run TypeScript checks across the workspace                                         |
| `pnpm lint`             | Run ESLint                                                                         |
| `pnpm format`           | Format files with Prettier                                                         |
| `pnpm db:generate`      | Generate a Drizzle migration from the schema                                       |
| `pnpm db:setup`         | Apply migrations and seed content                                                  |
| `pnpm db:reset`         | Delete the database and rebuild it                                                 |

## API

| Route                                                                             | Purpose                                                                |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `GET /api/health`                                                                 | Service status, version, content hash, and counts (`503` until seeded) |
| `GET /api/meta`, `GET /api/meta/topics/:id`                                       | Domains, topics, notes, and counts                                     |
| `POST /api/show/exercise`, `POST /api/show/validate`, `GET /api/show/stats`       | Deterministic `show` output generation, validation, and stats          |
| `POST /api/subnet/exercise`, `POST /api/subnet/validate`, `GET /api/subnet/stats` | Subnetting drill generation, validation, and stats                     |
| `GET /api/labs`, `GET /api/labs/:id`, `POST /api/labs/:id/sessions`               | NetSim lab catalog and session tracking                                |
| `/api/attempts/*`, `/api/stats/*`, `/api/plan/*`                                  | Quizzes, mock exams, metrics, error notebook, and daily plan           |
| `/api/settings`, `/api/imports`, `/api/backup/*`, `/api/editor/*`                 | Preferences, deck imports, backup/restore, and local content editing   |

## Packages

| Package         | Contents                                                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@ccna/shared`  | Pure logic with no I/O: IPv4/IPv6 math, subnetting, `show` output drills, NetSim IOS engine, exam scoring, study plan, SRS, and Zod schemas                                                              |
| `@ccna/content` | CC0 content bundle: 6 domains, 12 topics with notes, 28 procedural generators, 17 authored questions, and 17 cards (verify counts with `pnpm validate:content`, which also validates all 33 NetSim labs) |
| `@ccna/server`  | Hono API, Drizzle ORM, SQLite migrations, and production static serving                                                                                                                                  |
| `@ccna/web`     | Vite, React 19, React Router, and Tailwind 4 PWA                                                                                                                                                         |

## Content validation

- The content bundle is validated with Zod before touching SQLite. A question without an explanation, domain weights that do not sum to 100, a missing `topicId`, or an orphan generator fails `pnpm validate:content` and CI.
- Content ingest is idempotent. It compares `contentHash` and rewrites content tables only when the bundle changes.
- Generated questions are never committed. Only deterministic generators live in the repository.

## Roadmap

- [PLAN-CLI-DRILLS.md](./PLAN-CLI-DRILLS.md) outlines the standalone design for fast Cisco IOS CLI drills built on top of the existing NetSim engine.

## License

Code is licensed under MIT ([LICENSE](./LICENSE)). Original content is CC0.
