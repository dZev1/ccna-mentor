# Feature playbook — Lectura de outputs show (generador determinista)

Goal: Replace the Flashcards study surface in CCNA Mentor with a deterministic Cisco IOS `show` output reading trainer (`@ccna/shared/show`, `/api/show/*`, `show_sessions`, `/show-outputs`), and deliver a separate implementation plan document for CLI Drills.

1. [x] Trace the affected subsystem.
2. [x] `architect` for the shape.
3. [x] Write the throughput checkpoint as four todo items:
   - [x] **Blocking first steps.** Install Node 22 LTS + `pnpm install` + baseline `pnpm verify` green before delegating edits; lock `@ccna/shared/show` types and exports first so server and web code compile against one contract.
   - [x] **Independent workstreams.** Single owner for the tightly coupled `@ccna/shared/show` + `@ccna/server` + `@ccna/web` vertical slice (one worktree); independent CLI Drills plan doc written directly by coordinator in parallel or right after merge.
   - [x] **Shared mutable state.** Delegate works in its own isolated git worktree (`Workspace: "share"` or dedicated branch worktree); coordinator does not touch workspace files while delegate runs.
   - [x] **Smallest safe decomposition.** One implementation worker for the vertical slice because `@ccna/shared/show`, `packages/server/src/routes/show.ts`, and `packages/web/src/pages/ShowOutputs.tsx` share the exact exercise/validation contract and Drizzle migration; splitting them would multiply integration friction without speeding up delivery.
4. [x] Delegate code-writing to a subagent in an isolated worktree with scope, named data shape, organizing structure, and success criteria.
5. [x] Verify on the matching surface (full `pnpm verify` + isolated production instance per `.agents/skills/verify/SKILL.md` with browser UI + API read-back proof).
6. [x] Rebase into small, ordered commits (each unit verified before next).
7. [x] skip: Design is uncontested (follows existing deterministic `@ccna/shared/subnet` + `/api/subnet/*` + `subnet_sessions` pattern); `interrogate` not needed.
8. [x] skip: Local work on `main` without a PR request from user; leave clean ordered commits ready to push/PR.
9. [x] Write separate implementation plan for CLI Drills (`PLAN-CLI-DRILLS.md`).
