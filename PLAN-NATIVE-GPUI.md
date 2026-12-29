# Native GPUI port plan for ccna-mentor

## What changes

This plan ports `ccna-mentor` (37,965 lines of TypeScript across 4 packages) to a pure native Rust desktop application for Windows and Linux using GPUI, with no Electron, no embedded browser, and no web-to-native wrapper. The native app links SQLite in-process through `rusqlite`, drops the Hono HTTP server and PWA service worker, reads and writes existing `data/ccna.sqlite` databases and v1 JSON backups directly, and preserves deterministic parity across PRNG draws, IPv4/IPv6 math, procedural generators, NetSim IOS simulation, exam scoring, study planning, and FSRS-6 scheduling.

The plan is the deliverable. Do not implement any PR until the operator reviews the open product decisions and gives an explicit go.

## Settled architecture and prototype evidence

### Prototype findings (measured on this machine)

1. Local Windows toolchain check (`rustc -vV`, `vswhere.exe -products * -all`, `where.exe cmake`). This machine currently has `rustc 1.99.1` and `cargo 1.99.1` installed via Chocolatey for `x86_64-pc-windows-gnu`, with no `rustup`, no Visual Studio C++ Build Tools, no `cmake`, and no `~/.cargo` cache. GPUI on Windows targets Win32 and DirectX 11 through the `windows` crate and requires `x86_64-pc-windows-msvc`, Visual Studio Build Tools ("Desktop development with C++"), and `cmake`. `PR-00` therefore acts as the blocking toolchain and GPUI compile gate on both Windows and Linux.
2. Throwaway Rust parity prototype (`proto_parity.rs`, compiled with `rustc -O` against live TypeScript trunk output). UTF-16 `xmur3` plus `mulberry32` in Rust matched all 5 floating-point draws (`0.3315604536328465`, `0.47886435920372605`, `0.7150768989231437`, `0.8772664731368423`, `0.37126739183440804`), all 5 integer draws (`46, 93, 50, 49, 94`), and IPv6 EUI-64 link-local formatting (`fe80::250:79ff:fe66:680b`) bit for bit, running 100,000 PRNG draws in 0.174 ms.
3. Static data export prototype (measured against `packages/content` and `packages/shared`). All 6 domains, 12 topics, 17 authored questions, and 17 authored cards serialize to 45,896 bytes of JSON and round-trip to the exact trunk `contentHash` (`2021c1ac3a37b3028cbe57655b9da079752d0d28974fe0db7ea782fc672e052e`). All 38 NetSim labs contain zero closures or callbacks and serialize to 87,759 bytes of JSON. Embedding both static CC0 JSON files via `include_str!` adds 130.5 KiB to the binary and removes 6,250 lines of error-prone manual struct transcription.
4. Measured TypeScript trunk baselines on this machine (recorded before any Rust code exists):
   - `hashContent(bundle)`: 1.03 ms.
   - All 38 NetSim labs (`buildExpectedNetwork` + `recomputeTopology` + `gradeLab`): 65.01 ms total; slowest single lab `d1-transit-mtu-mismatch` at 11.64 ms.
   - 100 mixed `show` exercises (`generateShowExercise`): 8.90 ms.
   - 100 `subnet` exercises (`generateExercise`): 1.04 ms.
   - 353-question pool build plus 100-question weighted `buildAttempt`: 33.94 ms.
   - 100 iterations of `computePlan` plus `computeReadiness`: 5.31 ms.

### Architecture choices (`/architect`)

Two shapes were compared at each boundary.

1. Cargo workspace shape.
   - Shape A (chosen): Five crates (`crates/ccna-core`, `crates/ccna-netsim`, `crates/ccna-content`, `crates/ccna-store`, `crates/ccna-app`).
   - Shape B (rejected): Two crates (`engine` and `app`).
   - Reason: Cargo enforces the zero-I/O rule at compile time (`ccna-core` and `ccna-netsim` cannot depend on `rusqlite` or `gpui`), isolates the 13,000-line NetSim engine from UI rebuilds, runs pure logic tests in seconds on headless runners with no GPU, and lets parallel PRs edit disjoint crates.
2. GPUI UI component layer.
   - Shape A (chosen): `gpui-kit` (Longbridge, Apache-2.0, bundles pinned `gpui` plus styled `Input`, `Textarea`, `Select`, `Slider`, `Dialog`, `Table`, `Markdown`, and `Scrollable` controls) for standard forms and layouts, paired with raw GPUI `canvas` plus `PathBuilder` plus shaped text for `TopologyCanvas` and a custom focusable GPUI entity for `IosTerminalView`.
   - Shape B (rejected): Raw `gpui` plus `gpui_platform` with hand-built text inputs, IME handling, dropdowns, sliders, and modals.
   - Reason: Building cross-platform Win32 and Wayland text input, selection, clipboard, and IME from scratch adds thousands of lines of brittle UI code. `PR-00` verifies the exact pinned `gpui-kit` release on Windows DirectX 11 and Linux Vulkan (Wayland, X11, and Lavapipe) before any UI PR starts.
3. Application state and SQLite threading.
   - Shape A (chosen): One `AppStore` GPUI Global wrapping a single WAL `rusqlite::Connection` (`PRAGMA foreign_keys = ON`, `busy_timeout = 5000`, custom `unicase` collation for `.apkg` imports), offloading `.apkg` extraction, backup restore, and ingest onto `cx.background_executor()`. Reactive `Entity<AppState>` owns active route, locale, and cached metadata; transient sessions (`ExamSessionEntity`, `QuizSessionEntity`, `LabWorkspaceEntity`) live in view-owned entities.
   - Shape B (rejected): Opening ad-hoc SQLite connections per view or storing domain state inside global singletons.
   - Reason: One connection owner prevents WAL lock contention, guarantees foreign-key enforcement everywhere, and keeps UI frames smooth during 64 MiB `.apkg` or backup I/O.
4. Automated live verification for native UI.
   - `PR-00` creates `.agents/skills/verify-native/SKILL.md` and adds `--smoke-route <route> --screenshot <path> --db <temp.sqlite>` plus GPUI `#[gpui::test]` (`TestAppContext`) support to `ccna-app`.
   - Every live verification step runs in an isolated git worktree against a disposable SQLite file under `tmp/` or OS temp dir and never touches `data/ccna.sqlite`. Linux CI executes headless Vulkan rendering with Mesa Lavapipe (`mesa-vulkan-drivers` and `xvfb`).

### Parity hazards captured in the design

- `AGENTS.md` is stale about the visual theme. It mentions Windows Aero, while `packages/web/src/index.css` and `packages/web/src/layout/` implement an Ubuntu 10.04 GNOME 2 Classic ("Radiance + Aubergine") desktop shell.
- `settings.value` in SQLite stores JSON-encoded text (for example `"\"2026-06-01\""` and `"60"`), because Drizzle uses `text(..., { mode: 'json' })`. `ccna-store` must preserve JSON encoding for backward compatibility with existing `data/ccna.sqlite` files.
- `cards.id` patterns are load-bearing: `imp-<importId>-<index>` is matched by `deleteImport`, `lab-card-<labId>` is upserted when a non-sandbox lab reaches `solved` or `gave-up`, and `edit-<slug>` is used by the local editor.
- `stats/errors` folds non-sandbox `lab_sessions` with `status = 'gave-up'` into topic error groups, and `buildStudySnapshot` folds both `solved` (1.0) and `gave-up` (0.0) non-sandbox labs into domain accuracy and topic coverage.
- `review_log.grade` stores `0..=3` in SQLite while retention stats map it to `1..=4`, and `srs_cards.fsrs_state` stores FSRS-6.0 JSON (`ts-fsrs@5.4.2`, 21 weights, `enable_fuzz = false`, `enable_short_term = true`). `ccna-core` will port the ~300-line FSRS-6 formulas directly and test against `ts-fsrs` golden fixtures rather than assuming `rs-fsrs` matches `learning_steps`.
- TypeScript `localeCompare` appears in 6 files (`exam/score.ts`, `srs/queue.ts`, `labs/state.ts`, `labs/engine/stp.ts`, `labs/render.ts`, `content/cli/variety.ts`); Rust will use deterministic ASCII/case-folded ordering verified against golden outputs.
- `ipv4/subnet.ts` uses `u64` spans up to `2^32` (`u32::MAX as u64 + 1`) and wrapping 32-bit distractor arithmetic (`wrapping_add`/`wrapping_sub`).

## Product decisions for operator review

The plan assumes the recommended option below for each product call. Tell me before saying go if you want to flip any of the three.

1. Repository layout. Default: coexist in this repository (`Cargo.toml` and `crates/` alongside `packages/`) until native parity is proven, with optional `PR-16` to retire `packages/` and Docker if desired. Alternative: keep both targets permanently (skip `PR-16`), or replace `packages/` on a migration branch.
2. Visual theme. Default: faithful port of the current Ubuntu 10.04 GNOME 2 Radiance + Aubergine shell (`packages/web/src/index.css`), upgrading the decorative titlebar controls (`-`, maximize, close) to real native OS window actions. Alternative: modern default `gpui-kit` chrome with Ubuntu orange and aubergine accents, or Windows Aero glass.
3. Flashcards SRS screen. Default: match the exact 10 screens in `packages/web` while keeping full `srs_cards` and `review_log` SQLite, FSRS-6, editor, import, and backup parity. Alternative: add a dedicated Flashcards SRS review screen as an extra PR after `PR-10`.

## PR ids in landing order

1. `PR-00`: Rust workspace, Windows and Linux GPUI boot, golden parity exporter, and native verify skill
2. `PR-01`: `ccna-core` foundation (`rng`, `ipv4`, `ipv6`, `content` schema and hash, tabular import, backup schema)
3. `PR-02`: `ccna-core` drills and scoring (`subnet`, `show`, `exam`, `plan`, `srs` FSRS-6, `quizgen`)
4. `PR-04`: `ccna-netsim` model, 38 embedded labs, and L2/L3 protocol engine
5. `PR-03`: `ccna-content` embedded CC0 bundle and 28 procedural generators
6. `PR-05`: `ccna-netsim` IOS/PC CLI parser, help tree, renderers, and semantic grader
7. `PR-06`: `ccna-store` SQLite compatibility layer, migrations, ingest, `.apkg` importer, backup, and queries
8. `PR-07`: `ccna-app` shell, Radiance + Aubergine theme, bilingual i18n, global store, and navigation (operator review gate)
9. `PR-08`: Dashboard, Study Plan, and Error Notebook screens (operator review gate)
10. `PR-09`: Show Outputs and Subnetting drill screens (operator review gate)
11. `PR-10`: Quiz, Timed Mock Exam, and shared `QuestionPanel` (operator review gate)
12. `PR-11`: Content reader, Markdown renderer, and local Content Editor modals (operator review gate)
13. `PR-12`: Settings, native `.apkg`/CSV/TSV importer, and JSON Backup/Restore (operator review gate)
14. `PR-13`: NetSim `TopologyCanvas` and `IosTerminalView` custom GPUI widgets (operator review gate)
15. `PR-14`: Labs catalog and interactive `LabWorkspace` screen (operator review gate)
16. `PR-15`: Windows and Linux packaging, CI matrix, documentation update, and full end-to-end verification (operator review gate)
17. `PR-16` (optional): Retire `packages/` web app and Docker deployment

## Dependency graph and file ownership

```text
trunk
  └─ PR-00 (Cargo workspace, GPUI boot, golden exporter, verify-native skill)
       └─ PR-01 (ccna-core foundation)
            ├─ PR-02 (ccna-core drills, exam, plan, FSRS-6, quizgen)
            │    └─ PR-03 (ccna-content JSON bundle + 28 generators)
            └─ PR-04 (ccna-netsim model, 38 labs JSON, L2/L3 engine)
                 └─ PR-05 (ccna-netsim CLI, help tree, renderers, grader)
                      └─ PR-06 (ccna-store SQLite, ingest, .apkg, backup) [waits on PR-03 + PR-05]
                           └─ PR-07 (ccna-app shell, theme, i18n, stubs)
                                ├─ PR-08 (views/dashboard, plan, review)
                                ├─ PR-09 (views/show_outputs, subnetting)
                                ├─ PR-10 (views/quiz, exam, widgets/question_panel)
                                ├─ PR-11 (views/content, widgets/markdown, editor modals)
                                ├─ PR-12 (views/settings, backup, native file dialogs)
                                └─ PR-13 (widgets/topology_canvas, ios_terminal)
                                     └─ PR-14 (views/labs, widgets/grade_report)
                                          └─ PR-15 (packaging, CI, docs, full E2E) [waits on PR-08..12 + PR-14]
                                               └─ PR-16 (optional: retire packages/)
```

### Parallel lanes and file boundaries

- Only `PR-00` branches directly from trunk. Every later PR branches from its listed parent commit in its own git worktree.
- Wave 1 parallel split: `PR-02` + `PR-03` own `crates/ccna-core/` and `crates/ccna-content/`; `PR-04` + `PR-05` own `crates/ccna-netsim/`. Zero overlapping files.
- Wave 3 parallel split: `PR-07` creates the `Route` enum and stub module files for every view (`crates/ccna-app/src/views/*.rs`). `PR-08` through `PR-13` edit only their assigned view and widget files with zero shared edits.

| PR      | Branches from         | Exclusive file paths                                                                                                                                                                                          |
| ------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PR-00` | `main`                | `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `crates/ccna-app/{Cargo.toml,src/main.rs}`, `tools/parity/export-golden.ts`, `tools/parity/golden/`, `.agents/skills/verify-native/SKILL.md`, `.gitignore` |
| `PR-01` | `PR-00`               | `crates/ccna-core/{Cargo.toml,src/{lib.rs,rng.rs,ipv4/**,ipv6/**,content/**,import_tabular.rs,backup.rs},tests/foundation_parity.rs}`                                                                         |
| `PR-02` | `PR-01`               | `crates/ccna-core/src/{subnet/**,show/**,exam/**,plan/**,srs/**,quizgen/**}`, `crates/ccna-core/tests/drills_parity.rs`                                                                                       |
| `PR-03` | `PR-02`               | `crates/ccna-content/**`                                                                                                                                                                                      |
| `PR-04` | `PR-01`               | `crates/ccna-netsim/{Cargo.toml,assets/labs-catalog.json,src/{lib.rs,types.rs,ios_names.rs,state.rs,catalog.rs,engine/**},tests/engine_parity.rs}`                                                            |
| `PR-05` | `PR-04`               | `crates/ccna-netsim/src/{cli/**,render.rs,grade.rs}`, `crates/ccna-netsim/tests/cli_and_grade_parity.rs`                                                                                                      |
| `PR-06` | `PR-03` + `PR-05`     | `crates/ccna-store/**`                                                                                                                                                                                        |
| `PR-07` | `PR-06`               | `crates/ccna-app/src/{main.rs,app_store.rs,state.rs,routes.rs,theme.rs,i18n/**,icons/**,shell/**,views/mod.rs}` plus empty view stubs                                                                         |
| `PR-08` | `PR-07`               | `crates/ccna-app/src/views/{dashboard.rs,plan.rs,review.rs}`, `crates/ccna-app/src/widgets/stat_card.rs`                                                                                                      |
| `PR-09` | `PR-07`               | `crates/ccna-app/src/views/{show_outputs.rs,subnetting.rs}`, `crates/ccna-app/src/widgets/stat_chip.rs`                                                                                                       |
| `PR-10` | `PR-07`               | `crates/ccna-app/src/views/{quiz.rs,exam.rs}`, `crates/ccna-app/src/widgets/question_panel.rs`                                                                                                                |
| `PR-11` | `PR-07`               | `crates/ccna-app/src/views/content.rs`, `crates/ccna-app/src/widgets/{markdown.rs,content_editor.rs,card_dialog.rs,question_dialog.rs}`                                                                       |
| `PR-12` | `PR-07`               | `crates/ccna-app/src/views/{settings.rs,backup_panel.rs}`                                                                                                                                                     |
| `PR-13` | `PR-07`               | `crates/ccna-app/src/widgets/{topology_canvas.rs,ios_terminal.rs}`                                                                                                                                            |
| `PR-14` | `PR-13`               | `crates/ccna-app/src/views/labs.rs`, `crates/ccna-app/src/widgets/grade_report.rs`                                                                                                                            |
| `PR-15` | `PR-08..12` + `PR-14` | `packaging/**`, `.github/workflows/native.yml`, `crates/ccna-app/src/paths.rs`, `README.md`, `AGENTS.md`, `tools/bench-native.rs`                                                                             |
| `PR-16` | `PR-15`               | Deletion of `packages/`, `Dockerfile`, `docker-compose.yml`, `package.json`, `pnpm-*`, `tsconfig.base.json`, `eslint.config.js`                                                                               |

---

## PR checklist

### PR-00: Rust workspace, Windows and Linux GPUI boot, golden exporter, and verify skill

- [ ] **Depends on:** none (branches from `main`). Host prerequisite on Windows: `rustup` with `x86_64-pc-windows-msvc`, Visual Studio C++ Build Tools, and `cmake`; on Linux: `libvulkan1`, `mesa-vulkan-drivers`, `libwayland-dev`, `libxkbcommon-dev`, `libxcb1-dev`, `libfontconfig-dev`, `pkg-config`.
- [ ] **Files:** `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `crates/ccna-app/Cargo.toml`, `crates/ccna-app/src/main.rs`, `tools/parity/export-golden.ts`, `tools/parity/golden/`, `.agents/skills/verify-native/SKILL.md`, `.gitignore` (add `target/`).
- [ ] **Change:** Initialize the Cargo workspace pinned to a tested `gpui-kit` release, render a minimal native GPUI window supporting `--smoke-route <route> --screenshot <path> --db <temp.sqlite>`, create `.agents/skills/verify-native/SKILL.md` for isolated native verification, and add `tools/parity/export-golden.ts` that exports deterministic TypeScript golden fixtures (PRNG, IPv4/IPv6, `contentHash`, subnet, show, 28 generators, exam, plan, FSRS-6, all 38 NetSim lab boot/solution/grade transcripts, and a reference SQLite + backup fixture).
- [ ] **Observable result:** Running `cargo run -p ccna-app` opens a native GPUI window on Windows (DX11) and Linux (Vulkan) displaying "CCNA Mentor Native", exits cleanly on window close, and `--smoke-route / --screenshot <file>` saves a non-empty PNG. `pnpm verify` remains green.
- [ ] **Unit verification:** `pnpm exec tsx tools/parity/export-golden.ts --check` passes and emits `contentHash = 2021c1ac3a37b3028cbe57655b9da079752d0d28974fe0db7ea782fc672e052e`; `cargo test -p ccna-app` passes a `#[gpui::test]` window mount check; `pnpm verify` passes.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree. Launch `ccna-app --smoke-route / --screenshot <temp>/pr00.png --db <temp>/pr00.sqlite` on Windows (and on Linux under `xvfb-run` with Lavapipe). Pass predicate: exit code 0, PNG dimensions >= 800x600, non-blank frame, and live `data/ccna.sqlite` untouched.
- [ ] **Perf verification:** Metric: release cold start to first rendered frame (`ccna-app --release --smoke-route / --exit-after-first-frame`). Baseline: establish PR-00 release startup time (target reference against Node+Vite dev/prod ready ~1,500 ms). Fail threshold: > 600 ms cold start to first frame on Windows DX11 or > 800 ms on Linux Vulkan hardware.

### PR-01: `ccna-core` foundation (`rng`, `ipv4`, `ipv6`, `content` schema/hash, tabular import, backup schema)

- [ ] **Depends on:** `PR-00`.
- [ ] **Files:** `crates/ccna-core/Cargo.toml`, `crates/ccna-core/src/{lib.rs,rng.rs,ipv4/**,ipv6/**,content/**,import_tabular.rs,backup.rs}`, `crates/ccna-core/tests/foundation_parity.rs`.
- [ ] **Change:** Implement zero-I/O `ccna-core` foundational modules: UTF-16 `xmur3`/`mulberry32` PRNG (matching full-slice Fisher-Yates `sample`), IPv4 CIDR/VLSM/summarize/LPM (`u32` addresses with `u64` span bounds), IPv6 RFC 5952 parsing/formatting/EUI-64 (`u128`), `ContentBundle` validation and canonical JSON SHA-256 `hash_content`, RFC 4180 CSV/TSV parser, and v1 `Backup` serde validation with row-count caps.
- [ ] **Observable result:** `ccna-core` compiles with zero I/O crates (`cargo tree -p ccna-core` contains no `rusqlite`, `gpui`, `tokio`, or `reqwest`) and reproduces every TypeScript foundation golden fixture byte for byte.
- [ ] **Unit verification:** `cargo test -p ccna-core --test foundation_parity` passes 100% of golden vectors including `hash_content(bundle) == 2021c1ac3a37b3028cbe57655b9da079752d0d28974fe0db7ea782fc672e052e`, `/0` and `/31` RFC 3021 edge cases, and embedded IPv4-in-IPv6 parsing.
- [ ] **Live verification:** Run the CLI parity runner via `.agents/skills/verify-native/SKILL.md` in an isolated worktree comparing `ccna-core` output against live `packages/shared` TypeScript execution on 50 randomized seeds. Pass predicate: 0 diffs across PRNG, VLSM, EUI-64, and `contentHash`.
- [ ] **Perf verification:** Metric: `hash_content(bundle)` latency over 100 runs in release mode (`cargo test --release -p ccna-core -- --nocapture perf_hash`). Trunk TS baseline: 1.03 ms per call. Fail threshold: > 0.50 ms per call in Rust release.

### PR-02: `ccna-core` drills and scoring (`subnet`, `show`, `exam`, `plan`, `srs` FSRS-6, `quizgen`)

- [ ] **Depends on:** `PR-01`.
- [ ] **Files:** `crates/ccna-core/src/{subnet/**,show/**,exam/**,plan/**,srs/**,quizgen/**}`, `crates/ccna-core/tests/drills_parity.rs`.
- [ ] **Change:** Port the 14 subnetting drill types, the 6 Cisco IOS `show` output generators plus `mixed`, weighted exam attempt selection and 300 to 1000 scorer, Lagrange binary-search minute allocator and readiness score, exact FSRS-6.0 scheduler (`ts-fsrs@5.4.2` 21 weights, `learning_steps`, `enable_fuzz = false`, JSON `fsrs_state` round-trip), and `quizgen` option builder/validator.
- [ ] **Observable result:** All procedural drills, exam scoring, study plans, and FSRS-6 scheduling states match the TypeScript golden fixtures deterministically for identical seeds and timestamps.
- [ ] **Unit verification:** `cargo test -p ccna-core --test drills_parity` passes across all 14 subnet types, all 6 `show` types + `mixed`, 30/60/100-question exam builds, 60-day study plans, and 50-step FSRS-6 review sequences (`fsrs_state` JSON diff tolerance <= 1e-9 on floats, exact on `due`, `reps`, `lapses`, `state`).
- [ ] **Live verification:** Run the cross-language parity runner via `.agents/skills/verify-native/SKILL.md` in an isolated worktree generating 100 fresh `show` and `subnet` exercises plus 10 FSRS-6 review chains from both Rust and TS. Pass predicate: 100% exact option, highlight line, answer, and score agreement.
- [ ] **Perf verification:** Metrics: 100 mixed `show` exercises, 100 `subnet` exercises, and 100 `compute_plan` + `compute_readiness` iterations in release mode. Trunk TS baselines: 8.90 ms (`show`), 1.04 ms (`subnet`), 5.31 ms (`plan`). Fail thresholds: > 3.0 ms (`show`), > 0.5 ms (`subnet`), > 2.0 ms (`plan`).

### PR-03: `ccna-content` embedded CC0 bundle and 28 procedural generators

- [ ] **Depends on:** `PR-02`.
- [ ] **Files:** `crates/ccna-content/Cargo.toml`, `crates/ccna-content/assets/content-bundle.json`, `crates/ccna-content/src/{lib.rs,bundle.rs,generators/**}`, `crates/ccna-content/tests/content_parity.rs`.
- [ ] **Change:** Embed the exported 45.9 KiB CC0 `content-bundle.json` via `include_str!`, port all 28 procedural generators (12 static-case and 16 bespoke), and expose `validated_bundle()` enforcing domain weights sum to 100, unique IDs, non-empty explanations, variety (>= 3 distinct stems per difficulty in 8 draws), and exam-quota coverage.
- [ ] **Observable result:** `ccna-content` produces the full 353-question attempt pool and identical `contentHash` to `@ccna/content` with zero runtime filesystem reads.
- [ ] **Unit verification:** `cargo test -p ccna-content` validates all 6 domains, 12 topics, 17 questions, 17 cards, and all 28 generators against TypeScript golden outputs for difficulties 1 to 5.
- [ ] **Live verification:** Run the parity verifier via `.agents/skills/verify-native/SKILL.md` in an isolated worktree building a 100-question mock exam pool in both Rust and TypeScript from the same seed. Pass predicate: identical `contentHash`, identical 353-item pool count, and identical 100 selected items.
- [ ] **Perf verification:** Metric: 353-question pool generation plus 100-question `build_attempt` in release mode. Trunk TS baseline: 33.94 ms. Fail threshold: > 10.0 ms.

### PR-04: `ccna-netsim` model, 38 embedded labs, and L2/L3 protocol engine

- [ ] **Depends on:** `PR-01`. (Runs in parallel with `PR-02` and `PR-03`.)
- [ ] **Files:** `crates/ccna-netsim/Cargo.toml`, `crates/ccna-netsim/assets/labs-catalog.json`, `crates/ccna-netsim/src/{lib.rs,types.rs,ios_names.rs,state.rs,catalog.rs,engine/{mod.rs,helpers.rs,stp.rs,ospf.rs,dhcp.rs,forwarding.rs}}`, `crates/ccna-netsim/tests/engine_parity.rs`.
- [ ] **Change:** Embed the exported 87.8 KiB `labs-catalog.json` (all 38 labs, 0 closures), port `NetworkState`, `DeviceState`, deterministic MAC derivation, Cisco interface name normalization, `check_labs_catalog` (including CTF redundant-copy rules), and `recompute_topology` (links, EtherChannel LACP/PAgP/static, PVST STP Dijkstra, OSPFv2 and OSPFv3 Dijkstra, DHCP + relay + APIPA, IPv4/IPv6 forwarding, ACL hit counting, and PAT/NAT overload).
- [ ] **Observable result:** `ccna-netsim` loads and validates all 38 labs and computes identical STP root/port states, OSPF/OSPFv3 neighbor states and routes, DHCP leases, and packet forwarding traces to `@ccna/shared/labs`.
- [ ] **Unit verification:** `cargo test -p ccna-netsim --test engine_parity` passes catalog validation (all 38 labs) and matches golden topology states for every protocol (STP, EtherChannel, OSPFv2, OSPFv3, DHCP relay, ACL, NAT).
- [ ] **Live verification:** Run the engine parity check via `.agents/skills/verify-native/SKILL.md` in an isolated worktree loading all 38 lab initial states through both Rust and TS `recomputeTopology`. Pass predicate: 0 route, adjacency, STP role, or DHCP lease mismatches.
- [ ] **Perf verification:** Metric: `recompute_topology` across all 38 initial topologies in release mode. Trunk TS baseline: subset of 65.01 ms full-lab suite (< 11.64 ms per lab). Fail threshold: > 15.0 ms total across all 38 labs or > 2.0 ms on the largest campus lab.

### PR-05: `ccna-netsim` IOS/PC CLI parser, help tree, renderers, and semantic grader

- [ ] **Depends on:** `PR-04`.
- [ ] **Files:** `crates/ccna-netsim/src/{cli/**,render.rs,grade.rs}`, `crates/ccna-netsim/tests/cli_and_grade_parity.rs`.
- [ ] **Change:** Port all 12 IOS CLI modes, PC commands, shortest-prefix command matching with `% Ambiguous command` and caret `^` error markers, output pipes (`include`/`exclude`/`begin`/`section`), the declarative `MODE_HELP` tree for `?` help and `Tab` completion, all 18 `show` renderers, `apply_script`, `extract_semantic_config`, all 9 functional checks, and semantic plus CTF blind grading.
- [ ] **Observable result:** Booting, applying every lab's `solution` script in strict mode, and grading every non-sandbox lab passes 35 of 35 graded labs (38 total with 3 sandboxes) with matching scores, functional checks, semantic diffs, and CTF flags.
- [ ] **Unit verification:** `cargo test -p ccna-netsim --test cli_and_grade_parity` passes all 38 labs (`initial` fails checks, `solution` scores 100 and passes), `?` help snapshots, `Tab` completion snapshots, and `show running-config` rendering parity.
- [ ] **Live verification:** Run the full NetSim transcript parity script via `.agents/skills/verify-native/SKILL.md` in an isolated worktree comparing Rust and TS outputs for every command in all 38 lab solutions plus 20 negative/broken config transcripts. Pass predicate: 100% pass/fail, score, flag, and semantic diff parity.
- [ ] **Perf verification:** Metric: boot + apply solution + `recompute_topology` + `grade_lab` across all 38 labs in release mode. Trunk TS baseline: 65.01 ms total, 11.64 ms slowest lab (`d1-transit-mtu-mismatch`). Fail threshold: > 25.0 ms total or > 3.0 ms slowest lab.

### PR-06: `ccna-store` SQLite compatibility layer, migrations, ingest, `.apkg` importer, backup, and queries

- [ ] **Depends on:** `PR-03`, `PR-05`.
- [ ] **Files:** `crates/ccna-store/Cargo.toml`, `crates/ccna-store/src/{lib.rs,db.rs,migrations.rs,ingest.rs,apkg.rs,backup.rs,repos/{attempts.rs,drills.rs,editor.rs,imports.rs,labs.rs,meta.rs,plan.rs,reviews.rs,settings.rs,stats.rs}}`, `crates/ccna-store/tests/**`.
- [ ] **Change:** Implement the in-process SQLite store (`rusqlite` with `bundled` SQLite, WAL mode, `PRAGMA foreign_keys = ON`, `busy_timeout = 5000`) matching all 14 tables and 9 indexes of `packages/server/drizzle/0000..0006`. Implement idempotent content ingest by `contentHash`, `.apkg` import (`zip` + `zstd` + native `rusqlite` `unicase` collation + schema 18/protobuf/legacy JSON field extraction + 32 MiB/64 MiB safety caps + raw file archival), v1 JSON backup/restore (`replace`/`merge`), and all repository queries including `lab-card-*` auto-upsert, `gave-up` error aggregation, `buildStudySnapshot`, `review_log.grade` mapping, and `settings` JSON encoding.
- [ ] **Observable result:** `ccna-store` opens a SQLite database created by Node/Drizzle (`pnpm db:setup` on a temp DB) with zero schema errors, skips redundant ingest because `contentHash` matches, imports real `.apkg`/CSV/TSV decks, and round-trips v1 JSON backups bidirectionally with `packages/server`.
- [ ] **Unit verification:** `cargo test -p ccna-store` passes schema migration tests (fresh DB and pre-existing Drizzle DB), ingest idempotency, `.apkg` (schema 18, protobuf, legacy, bomb rejection), backup replace/merge with collision skipping, and all hidden cross-feature rules.
- [ ] **Live verification:** Run the bidirectional SQLite interoperability test via `.agents/skills/verify-native/SKILL.md` in an isolated worktree: seed a temp DB with `packages/server` (`CCNA_DB_URL=file:<temp>/interop.sqlite`), write an attempt + lab solve + custom card + settings from `ccna-store`, export a v1 backup from Rust, and restore/read it back via `packages/server` (and vice versa). Pass predicate: zero schema errors, 100% row equality, `contentHashMatches: true`, live `data/ccna.sqlite` untouched.
- [ ] **Perf verification:** Metrics: fresh DB migrate + seed ingest, and v1 JSON backup export + replace-restore on a 5,000-row fixture DB. Baseline: measure `packages/server` on the same 5,000-row fixture first during PR-06. Fail threshold: > 250 ms for fresh migrate + ingest or slower than Node baseline on backup/restore.

### PR-07: `ccna-app` shell, Radiance + Aubergine theme, bilingual i18n, global store, and navigation

- [ ] **Depends on:** `PR-06`.
- [ ] **Files:** `crates/ccna-app/src/{main.rs,app_store.rs,state.rs,routes.rs,theme.rs,i18n/{mod.rs,es.rs,en.rs},icons/**,shell/{mod.rs,top_panel.rs,window_chrome.rs,sidebar.rs,bottom_panel.rs},views/{mod.rs,dashboard.rs,show_outputs.rs,subnetting.rs,quiz.rs,exam.rs,review.rs,labs.rs,plan.rs,content.rs,settings.rs}}` (view files are route stubs).
- [ ] **Change:** Wire `AppStore` GPUI Global (`ccna-store` + background executor) and `Entity<AppState>`, port all 354 `es`/`en` i18n keys with `{param}` interpolation persisted in `settings['locale']`, define Ubuntu 10.04 Radiance + Aubergine theme tokens (`#2c001e` aubergine wallpaper, `#f2f1f0` surface, `#dd4814` accent, `#300a24` terminal) and 14 custom SVG icons, and build the full desktop shell (Top GNOME 2 Panel with menus, `ES|EN` toggle, DB badge, 24h clock; custom native window frame with working minimize/maximize/close; Nautilus breadcrumb bar; grouped Places sidebar; Bottom Panel with window list and 4-cell workspace switcher).
- [ ] **Observable result:** Launching `ccna-app` opens the Radiance + Aubergine native window, switches smoothly across all 10 stubbed routes via sidebar, top menus, and bottom workspace switcher, toggles `ES`/`EN` live with persistence across restarts, and responds to native minimize/maximize/close buttons.
- [ ] **Unit verification:** `cargo test -p ccna-app` verifies 1:1 key parity across all 354 `es`/`en` keys, `{param}` interpolation, route switching via `#[gpui::test]` (`TestAppContext`), and locale persistence in temp SQLite.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree against a temp SQLite DB: open the window, navigate every sidebar item, click `ES|EN`, capture screenshots in both locales, relaunch, and verify the chosen locale persisted. Pass predicate: all 10 routes render inside the shell with no layout overflow and locale persists across restart.
- [ ] **Perf verification:** Metric: cold start to interactive shell first paint (including WAL DB open + content hash check) and idle memory RSS. Baseline: PR-00 cold start baseline. Fail threshold: cold start > 750 ms or idle RSS > 150 MiB.
- [ ] **Operator review gate:** Human reviews Windows/Linux shell screenshots, typography, Radiance + Aubergine colors, and native window controls before merge.

### PR-08: Dashboard, Study Plan, and Error Notebook screens

- [ ] **Depends on:** `PR-07`. (Runs in parallel with `PR-09` through `PR-13`.)
- [ ] **Files:** `crates/ccna-app/src/views/{dashboard.rs,plan.rs,review.rs}`, `crates/ccna-app/src/widgets/stat_card.rs`.
- [ ] **Change:** Implement `Dashboard` (color-coded exam countdown, 4 `StatCard`s, 4-factor readiness progress bars, top 3 weak domains), `Plan` (inline collapsible `examDate`/`minutesPerDay` editor, 4 summary stats, domain minute allocation list, day-by-day schedule cards with typed block chips), and `Review` (expandable error accordion grouped by topic including `gave-up` labs, miss counts, answer comparison, and explanations).
- [ ] **Observable result:** Dashboard reflects live SQLite stats, editing `examDate` or `minutesPerDay` on Plan updates the schedule and persists to SQLite, and Review expands missed items from both attempts and failed labs.
- [ ] **Unit verification:** `cargo test -p ccna-app views::dashboard views::plan views::review` tests empty-DB and populated-DB rendering and inline Plan settings save via `TestAppContext`.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree with a seeded temp DB containing missed questions and a `gave-up` lab: inspect Dashboard, update `minutesPerDay` on Plan, restart app, verify updated schedule and Review accordion items. Pass predicate: updated setting persists in SQLite and all 3 screens render cleanly in `ES` and `EN`.
- [ ] **Perf verification:** Metric: route switch render time to `/`, `/plan`, and `/review` on a 1,000-attempt DB fixture. Baseline: PR-07 stub route switch time. Fail threshold: > 33 ms (2 frames at 60 Hz) per route switch.
- [ ] **Operator review gate:** Human reviews Dashboard, Plan, and Review layout and interaction screenshots before merge.

### PR-09: Show Outputs and Subnetting drill screens

- [ ] **Depends on:** `PR-07`. (Runs in parallel with `PR-08` and `PR-10` through `PR-13`.)
- [ ] **Files:** `crates/ccna-app/src/views/{show_outputs.rs,subnetting.rs}`, `crates/ccna-app/src/widgets/stat_chip.rs`.
- [ ] **Change:** Implement `ShowOutputs` (command selector for `mixed` + 6 IOS commands, difficulty 1 to 5 slider, 5 `StatChip`s with live elapsed timer, dark navy `#0b1524` monospace terminal with line numbers and post-answer amber `highlightLines`, `1` to `4` / `a` to `d` and `Enter` hotkeys, explanation panel, and per-command accuracy grid) and `Subnetting` (14 exercise types selector, difficulty 1 to 5, 5 `StatChip`s, `Enter`-to-submit-or-next text input, validation result and explanation). Both record every submission to `show_sessions` and `subnet_sessions` in SQLite.
- [ ] **Observable result:** Users can drill Show Outputs and Subnetting keyboard-only, see immediate line highlights and explanations, and see updated global stats persist across restarts.
- [ ] **Unit verification:** `cargo test -p ccna-app views::show_outputs views::subnetting` tests hotkey selection (`1`..`4`, `a`..`d`, `Enter`), highlight line rendering, and SQLite row insertion (`resolvedType` stored for `mixed` show drills) via `TestAppContext`.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree: complete 2 Show Outputs exercises (`mixed` + `ip-route`) and 2 Subnetting exercises (IPv4 + IPv6 EUI-64) via keyboard, capture post-answer screenshots, and inspect `show_sessions` and `subnet_sessions` rows in the temp SQLite DB. Pass predicate: amber evidence lines highlighted, exact rows written to SQLite, streak and global stats updated.
- [ ] **Perf verification:** Metric: keypress-to-paint latency from `Enter` validation to next exercise render. Trunk TS baseline: 8.90 ms / 100 show exercises (< 0.1 ms logic). Fail threshold: > 16.6 ms (1 frame at 60 Hz).
- [ ] **Operator review gate:** Human reviews Show Outputs terminal readability, highlight contrast, and keyboard drill cadence before merge.

### PR-10: Quiz, Timed Mock Exam, and shared `QuestionPanel`

- [ ] **Depends on:** `PR-07`. (Runs in parallel with `PR-08`, `PR-09`, `PR-11` through `PR-13`.)
- [ ] **Files:** `crates/ccna-app/src/views/{quiz.rs,exam.rs}`, `crates/ccna-app/src/widgets/question_panel.rs`.
- [ ] **Change:** Implement shared `QuestionPanel` (`single`, `multi`, and `ordered` with click-order badges, reset-order button, expected-position reveal, and `1..N`/`a..f` hotkeys), `Quiz` (setup with domain chips, filtered topic dropdown, difficulty, count 5/10/15/20; running with immediate feedback; summary with domain breakdown), and `Exam` (30/60/100 setup with duration estimate, live countdown turning red `<= 300s` with auto-submit at 0, 2-column question palette with unanswered/answered/flagged/current states, `ArrowLeft`/`ArrowRight`/`f` hotkeys, per-item `timeMs`, unanswered confirmation dialog, withholding correct answers and explanations until finish).
- [ ] **Observable result:** Full quiz and timed mock exam lifecycles run smoothly, persist `attempts` and `attempt_items` to SQLite, and feed missed items into the Error Notebook and Dashboard readiness score.
- [ ] **Unit verification:** `cargo test -p ccna-app views::quiz views::exam widgets::question_panel` tests all 3 question types, `Exam` answer withholding during active exam, flag toggling, auto-submit on timer expiration, and idempotent finish via `TestAppContext`.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree: complete a 5-question Quiz (verifying immediate explanation) and a 30-question Exam (flagging 1 item, using arrow keys, triggering unanswered confirm dialog, finishing), then verify `attempts` and `attempt_items` rows in temp SQLite and verify missed items appear in `/review`. Pass predicate: scaled score 300 to 1000 persisted, pass/fail matches cutoff, no answer leaked before exam finish.
- [ ] **Perf verification:** Metric: 100-question Exam start time (pool generation + SQLite insert + first render) and question-to-question switch latency. Trunk TS baseline: 33.94 ms pool generation. Fail threshold: > 50 ms to start a 100-question exam or > 16.6 ms per question switch.
- [ ] **Operator review gate:** Human reviews QuestionPanel ordered-item UX, Exam palette ergonomics, and keyboard navigation before merge.

### PR-11: Content reader, Markdown renderer, and local Content Editor modals

- [ ] **Depends on:** `PR-07`. (Runs in parallel with `PR-08` through `PR-10`, `PR-12`, `PR-13`.)
- [ ] **Files:** `crates/ccna-app/src/views/content.rs`, `crates/ccna-app/src/widgets/{markdown.rs,content_editor.rs,card_dialog.rs,question_dialog.rs}`.
- [ ] **Change:** Implement `Content` (domain-grouped topic list and `TopicDetailView` rendering title, objectives, and Spanish Markdown notes with safe GFM rendering styled in Radiance/aubergine with no raw HTML execution) and `ContentEditor` (`CardDialog` and `QuestionDialog` supporting 2 to 6 options with dynamic radio/checkbox/up-down reorder controls, `Escape`-to-close modals, full CRUD on `custom`/`imported` rows, and read-only protection on `original` rows).
- [ ] **Observable result:** All 12 topic study notes render cleanly with formatted headings, lists, bold orange emphasis, inline code, and aubergine code blocks; custom cards and questions can be created, edited, and deleted with immediate SQLite persistence.
- [ ] **Unit verification:** `cargo test -p ccna-app views::content widgets::markdown widgets::content_editor` verifies Markdown rendering of all 12 built-in topic notes (including unsafe URL stripping), `QuestionDialog` single/multi/ordered validation, and refusal to mutate `source = 'original'` rows via `TestAppContext`.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree: open 3 topic notes (`d1-ipv4-addressing`, `d2-stp`, `d5-acls`), create a custom `ordered` question and a custom card via modals, edit both, delete one, restart app, and confirm temp SQLite state. Pass predicate: clean Markdown layout with no clipped code blocks, `edit-*` IDs persisted, `original` items protected.
- [ ] **Perf verification:** Metric: open-to-render time for the largest topic Markdown note. Baseline: PR-07 route switch baseline. Fail threshold: > 25 ms initial parse and paint.
- [ ] **Operator review gate:** Human reviews Markdown typography, code block contrast, and modal editor forms before merge.

### PR-12: Settings, native `.apkg`/CSV/TSV importer, and JSON Backup/Restore

- [ ] **Depends on:** `PR-07`. (Runs in parallel with `PR-08` through `PR-11`, `PR-13`.)
- [ ] **Files:** `crates/ccna-app/src/views/{settings.rs,backup_panel.rs}`, `crates/ccna-app/Cargo.toml` (add `rfd` for native Windows/Linux file dialogs).
- [ ] **Change:** Implement `Settings` (language switcher, exam date input, minutes/day 10 to 180 slider, target retention 70% to 97% slider, pass threshold 600 to 950 slider, native OS file picker for `.apkg`/CSV/TSV with extension auto-detect, background-threaded import execution, import history list, and delete with confirmation removing `imp-*` cards and archived file) and `BackupPanel` (native save dialog for v1 JSON export, native open dialog for `replace`/`merge` restore with confirmation dialog and skipped-item report).
- [ ] **Observable result:** Users pick files with native Windows Explorer / XDG Desktop Portal dialogs, import Anki `.apkg` and CSV/TSV decks without blocking the UI thread, and export/restore v1 JSON backups compatible with the web app.
- [ ] **Unit verification:** `cargo test -p ccna-app views::settings views::backup_panel` verifies slider bounds, background import/export state transitions, delete cascade, and skipped-row reporting via `TestAppContext` (with injectable file-picker trait).
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree: import a test `.apkg` fixture and a CSV fixture, export a JSON backup, clear user data via `replace` restore of an earlier backup, then `merge` restore the exported backup, and delete one import. Pass predicate: UI remains responsive during import, exact card counts match in temp SQLite, archived file removed on delete.
- [ ] **Perf verification:** Metric: UI main-thread frame hitch during a 10 MiB `.apkg` import and backup export on background executor. Baseline: 16.6 ms 60 Hz frame budget. Fail threshold: any main-thread stall > 33 ms during background I/O.
- [ ] **Operator review gate:** Human reviews Settings form ergonomics, native file dialog integration on Windows and Linux, and destructive confirmation dialogs before merge.

### PR-13: NetSim `TopologyCanvas` and `IosTerminalView` custom GPUI widgets

- [ ] **Depends on:** `PR-07`. (Runs in parallel with `PR-08` through `PR-12`.)
- [ ] **Files:** `crates/ccna-app/src/widgets/{topology_canvas.rs,ios_terminal.rs}`.
- [ ] **Change:** Build the two bespoke interactive GPUI widgets in isolation:
  1. `TopologyCanvas` (`gpui::canvas` + `PathBuilder` + shaped text): auto-fit viewport (`min 760x320`), smart above/below label placement, perpendicular 26 px offset for parallel links, status colors and dashes (green solid up, amber dashed issues, red dashed down), vector router/switch/PC icons, dashed orange selection ring, dynamic IP/VLAN subtitles, haloed interface labels, 5 px drag-to-pan threshold, `0.6x` to `2.5x` scroll-wheel and `-`/`100%`/`+` button zoom, inverse world-to-screen hit testing, tooltips, and keyboard node selection.
  2. `IosTerminalView` (custom focusable GPUI entity): per-device tabs (`[IOS|SW|PC] hostname`), Clear button, `#300a24` aubergine scrollback, categorized line colors (`cmd`/`out`/`err`/`sys`), inline emerald prompt, `Enter`, immediate `?` contextual help preserving input buffer, `Tab` autocomplete, `ArrowUp`/`ArrowDown` per-device history, `Ctrl+Z` (`\x1a`), `Ctrl+C` (`^C`), `Ctrl+L`, `Escape` blur, and footer statusbar with `cliMode`.
- [ ] **Observable result:** Both widgets render and respond interactively inside a standalone dev/smoke route (`--smoke-route /dev/netsim-widgets`) across the largest multi-link campus topology (`d5-incident-campus-l2-meltdown`).
- [ ] **Unit verification:** `cargo test -p ccna-app widgets::topology_canvas widgets::ios_terminal` tests world-to-screen / inverse hit-test math, parallel-link offset geometry, drag vs click threshold, `?` input preservation, `Tab` completion, history navigation, and `Ctrl+Z`/`Ctrl+C`/`Ctrl+L` via `TestAppContext`.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree against `--smoke-route /dev/netsim-widgets` loaded with `d5-incident-campus-l2-meltdown`: pan, zoom to 2.0x, click `sw1` and `r1`, run `show ip int br`, type `conf t` + `?` + `Tab`, and capture screenshots. Pass predicate: crisp vector nodes/labels with no overlap, correct device tab switching on click, `?` prints help without clearing input, `Tab` completes command.
- [ ] **Perf verification:** Metric: per-frame paint time of `TopologyCanvas` during continuous pan/zoom on `d5-incident-campus-l2-meltdown` (largest multi-link campus lab) and scrollback paint time with 1,000 terminal lines in `IosTerminalView`. Baseline: 16.6 ms 60 Hz frame budget. Fail threshold: > 8.0 ms p95 frame paint time for either widget.
- [ ] **Operator review gate:** Human reviews `TopologyCanvas` visual clarity, pan/zoom feel, and `IosTerminalView` `?`/`Tab`/Ctrl-Z ergonomics before merge.

### PR-14: Labs catalog and interactive `LabWorkspace` screen

- [ ] **Depends on:** `PR-13`.
- [ ] **Files:** `crates/ccna-app/src/views/labs.rs`, `crates/ccna-app/src/widgets/grade_report.rs`.
- [ ] **Change:** Implement the `Labs` catalog (solved progress pill excluding sandboxes, domain/kind/difficulty filters, CTF `incidentCode` and status badges) and `LabWorkspace` combining `TopologyCanvas`, `IosTerminalView`, `GradeReportPanel` (score %, CTF `capturedFlag` box with native clipboard copy, functional checks, per-device semantic diff or CTF no-spoiler message), scenario panel, addressing table, progressive hint revealer, Reset, Verify, and Show Solution / Give Up (with CTF confirmation dialog), wired to `ccna-store` lab sessions and `lab-card-*` auto-card upserts.
- [ ] **Observable result:** Users can filter all 38 labs (including 5 CTF sidequests and 3 sandboxes), configure devices in the IOS terminal, watch link colors and subtitles update live on the topology map, verify and capture CTF flags, and see lab outcomes reflected on Dashboard, Plan, and Error Notebook.
- [ ] **Unit verification:** `cargo test -p ccna-app views::labs widgets::grade_report` verifies catalog filtering, solving a configure lab and a CTF lab end-to-end (checking `capturedFlag` copy and `lab-card-*` creation), and giving up on a lab (checking Error Notebook inclusion) via `TestAppContext`.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree: filter to `ctf`, open `ctf-sq01-silent-branch`, solve it via `IosTerminalView`, click Verify, assert Flag Captured banner and clipboard copy, then open a troubleshoot lab, click Give Up, and confirm it appears in `/review` and `lab-card-*` exists in temp SQLite. Pass predicate: 100% pass on CTF solve, live topology link transitions green, temp SQLite rows match schema.
- [ ] **Perf verification:** Metric: click-Verify-to-GradeReport-render latency on the slowest lab (`d1-transit-mtu-mismatch` and `d5-incident-campus-l2-meltdown`). Trunk TS baseline: 11.64 ms slowest lab logic. Fail threshold: > 20.0 ms total UI click-to-paint latency.
- [ ] **Operator review gate:** Human interactively solves one configure lab and one CTF lab on the real native window before merge.

### PR-15: Windows and Linux packaging, CI matrix, documentation update, and full end-to-end verification

- [ ] **Depends on:** `PR-08`, `PR-09`, `PR-10`, `PR-11`, `PR-12`, `PR-14`.
- [ ] **Files:** `crates/ccna-app/src/paths.rs`, `packaging/windows/**`, `packaging/linux/**`, `.github/workflows/native.yml`, `tools/bench-native.rs`, `README.md`, `AGENTS.md`.
- [ ] **Change:** Add cross-platform OS data directory resolution (Windows `%APPDATA%\ccna-mentor`, Linux `$XDG_DATA_HOME/ccna-mentor`, with `CCNA_DB_URL` / `--db` override for opening existing repo `data/ccna.sqlite`), build distributable Windows (`.exe` portable zip + optional MSI/WiX) and Linux (tarball + AppImage + `.desktop` icon entry + documented Vulkan/Wayland/X11 packages) artifacts, add GitHub Actions CI matrix running `cargo test`, `cargo clippy -- -D warnings`, `cargo fmt --check`, and Lavapipe headless smoke tests on Linux + MSVC tests on Windows, and update `README.md` and `AGENTS.md` (fixing the stale Windows Aero note and adding native verify commands).
- [ ] **Observable result:** Clean Windows and Linux release binaries launch outside the repo directory, create or migrate their local SQLite database automatically, pass every route smoke check, and pass full CI on both operating systems.
- [ ] **Unit verification:** `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, and `pnpm verify` (while `packages/` coexists) all pass with zero warnings.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree using the packaged Windows `.exe` and Linux AppImage/binary against a copy of a realistic pre-existing Drizzle `ccna.sqlite` database: exercise all 10 screens, switch `ES`/`EN`, import a deck, solve a lab, finish a quiz, export a backup, and confirm zero errors and clean exit. Pass predicate: all 10 routes verified on real packaged binaries on both OS targets, zero data loss on existing SQLite file.
- [ ] **Perf verification:** Run `tools/bench-native.rs` and record final release metrics table (cold start to first frame, idle RSS, active Lab RSS, all-38-lab grade time, 100-question exam build time, `TopologyCanvas` p95 frame time) side by side against the PR-00 and TypeScript trunk baselines. Fail threshold: any regression beyond the per-PR ceilings above, or release binary > 40 MiB stripped.
- [ ] **Operator review gate:** Human approves packaged Windows and Linux binaries, benchmark report, and final documentation before merge (and decides whether to proceed with optional `PR-16`).

### PR-16 (optional): Retire `packages/` web app and Docker target

- [ ] **Depends on:** `PR-15` and explicit operator approval to drop the web/Docker target.
- [ ] **Files:** Remove `packages/`, `Dockerfile`, `docker-compose.yml`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `tools/parity/export-golden.ts`; update `README.md`, `AGENTS.md`, and CI workflows to native-only.
- [ ] **Change:** Remove the TypeScript web/server packages and Docker deployment files once the native GPUI application is the sole target, keeping exported golden JSON test fixtures committed under `crates/` tests for regression protection.
- [ ] **Observable result:** Repository contains only the Rust/GPUI workspace, CC0 content assets, packaging scripts, and native CI.
- [ ] **Unit verification:** `cargo fmt --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build --release` passes cleanly with no Node or pnpm installed.
- [ ] **Live verification:** Run `.agents/skills/verify-native/SKILL.md` in an isolated worktree on the native-only checkout across all 10 routes. Pass predicate: exit 0 on every route and clean packaged build.
- [ ] **Perf verification:** Confirm final release cold-start and RSS match `PR-15` numbers within 5%.
- [ ] **Operator review gate:** Explicit human confirmation before deleting `packages/`.
