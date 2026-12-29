---
name: verify-native
description: Verify the native Rust/GPUI ccna-mentor desktop application and core crates in isolation against disposable SQLite databases without touching live user data.
---

# Native verification (`ccna-mentor`)

Follow these rules whenever verifying a native PR (`PR-00` through `PR-16`).

## Safety invariants

1. Never read, modify, or wipe `data/ccna.sqlite`.
2. Never run tests against the default OS user data directory (`%APPDATA%\ccna-mentor` or `$XDG_DATA_HOME/ccna-mentor`). Always pass `--db <temp-dir>/verify.sqlite` or `CCNA_DB_URL=<temp-dir>/verify.sqlite`.
3. Clean up temporary databases and screenshots in `tmp/` after inspection unless linked in the PR evidence.

## Layer checks

### 1. Rust unit, parity, and lint gates

On Windows (uses `tools/cargo-msvc.cmd` to load Visual Studio MSVC + CMake + `stable-x86_64-pc-windows-msvc`):

```powershell
.\tools\cargo-msvc.cmd fmt --check
.\tools\cargo-msvc.cmd clippy --workspace --all-targets -- -D warnings
.\tools\cargo-msvc.cmd test --workspace
```

On Linux:

```sh
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

### 2. Cross-language parity check (while `packages/` coexists)

```powershell
pnpm exec tsx tools/parity/export-golden.ts --check
```

### 3. Live native GPUI window verification via `gpui-kit` driver

`ccna-app` enables `gpui-kit`'s built-in `driver` feature (Direct3D 11 on Windows, WGPU/Vulkan on Linux) so live verification can drive clicks, keystrokes, queries, and PNG screenshots in-process over `GPUI_KIT_DRIVER=stdin`.

On Windows:

```powershell
$tmp = Join-Path $env:TEMP ("ccna-verify-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null
$env:GPUI_KIT_DRIVER = "stdin"
$env:GPUI_KIT_DRIVER_SIZE = "1280x800"
"screenshot $tmp\home.png`nquit" | .\tools\cargo-msvc.cmd run -p ccna-app -- --db "$tmp\verify.sqlite" --smoke-route /
```

On headless Linux CI without a physical GPU, run under Xvfb with Mesa Lavapipe:

```sh
printf 'screenshot /tmp/home.png\nquit\n' | \
  xvfb-run -a env VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.x86_64.json \
  GPUI_KIT_DRIVER=stdin GPUI_KIT_DRIVER_SIZE=1280x800 \
  cargo run -p ccna-app -- --db "$TMPDIR/verify.sqlite" --smoke-route /
```

Pass predicates:

- Driver replies report `{"ok":true,...}` for every command and process exits cleanly with code 0.
- Screenshot file exists, has valid PNG header, dimensions >= 800x600, and non-uniform pixel variance (not a blank frame).
- Disposable SQLite file contains the expected migrated tables and written rows after interactive scenarios.
- `data/ccna.sqlite` modification time and size are unchanged.
