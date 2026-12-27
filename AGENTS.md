# AGENTS.md

Instructions for AI coding agents working in `ccna-mentor`. See `README.md` for setup, commands, and API routes.

## Product & Licensing Invariants

- **Local and deterministic only.** No accounts, no cloud services, no telemetry, and no AI/LLM dependencies at runtime.
- **Public repo licensing.** Code is MIT; built-in study content is **CC0**. Never paste copyrighted CCNA dumps, third-party question banks, or vendor lab guides.
- **No committed generated questions.** Commit only deterministic procedural generators (`packages/content/src/generators`) or original authored items.

## Package Boundaries

- **`@ccna/shared` (`packages/shared`)** — Pure TypeScript logic with **zero I/O** (no filesystem, SQLite, network, or browser globals). Owns IPv4/IPv6 math, subnetting, `show` output drills, NetSim IOS engine and lab catalog (`src/labs`), exam scoring, study plan, SRS, and Zod schemas.
- **`@ccna/content` (`packages/content`)** — CC0 domains, topics, generators, authored questions, and cards. Must pass `pnpm validate:content` (domain weights sum to 100, valid `topicId` refs, required explanations, no orphan generators). Ingest is idempotent via `contentHash`.
- **`@ccna/server` (`packages/server`)** — Hono API, Drizzle ORM + SQLite (`src/db/schema.ts`), content ingest, and static SPA serving. Any schema edit requires generating a Drizzle migration with `pnpm db:generate` and verifying `pnpm db:setup` on a fresh database.
- **`@ccna/web` (`packages/web`)** — React 19 + Vite + Tailwind 4 PWA styled with a Windows Aero glass theme (`src/index.css`).
  - **Bilingual UI (`es` / `en`).** Never hardcode user-facing UI strings in components; add keys to `packages/web/src/i18n/es.ts` and `packages/web/src/i18n/en.ts` and read them via `useI18n()`.
  - Built-in CC0 study notes and flashcards are currently authored in Spanish; authored questions, procedural generators, and NetSim labs are written in English.

## Testing & Verification

- **Never touch the user's live data.** Do not read, modify, or wipe `data/ccna.sqlite`, and do not drive an existing server on port `8787` during tests or verification.
- **End-to-end verification.** Follow `.agents/skills/verify/SKILL.md` to launch an isolated production build on a disposable port and temp `CCNA_DB_URL` / `CCNA_DATA_DIR`, verify UI and API persistence, and clean up afterwards.
- **Required gate before finishing.** Run:

```sh
pnpm verify
```

This runs `validate:content`, `typecheck`, `lint`, `format:check`, `test`, and `build` across all workspace packages.
