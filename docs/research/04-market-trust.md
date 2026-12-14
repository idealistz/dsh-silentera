# 04 · Market, manifest, trust and licensing — DSH Desktop 2.0.27-next / dsh 0.3.0-rc.1

Research date: live install 2026-12-14. Sources: app `F:\Tool\dsh\DSH NEXT\resources\app.asar` (paths below are asar-relative), live profile `C:\Users\iedalistzz\.dsh\profiles\desktop`, logs, and shipped docs. Every claim carries a `path:line`; anything not provable from code or observed state is marked `to verify`.

---

## Overview

DSH Desktop ships one plugin runtime (Cordis), two market front-ends (official `dsh-community-market` + the Desktop-bundled third-party `dshmarket`), and one write path into a profile: `pnpm` in the profile directory, driven by `@deepseek-ai/dsh-plugin-manager`. There is no signature, no sandbox, and no permission model for plugin code; the only hard gates are (a) a semver `engines.dsh` check before and after install and (b) the `danger-full-access` requirement on the `plugin_manager` tool that a model calls. Plugins are `import()`ed into the DSH host process and inherit full user privileges; their npm `postinstall` scripts run with the same privileges at install time (node-gyp + VS2022 + Python were observed during the live install).

Numbers measured on this machine: install footprint **1388.9 MB** (`F:\Tool\dsh\DSH NEXT`, 8,997 files); `app.asar` **378,731,833 B** packed plus **402.7 MB** `app.asar.unpacked`; Electron **44.11.5** on Node **v24.22.3**; one third-party plugin (`@linxin666/dsh-web-all`) pulled **51 packages / 129.5 MB** into the profile in **3 m 47.6 s**.

---

## Evidence per claim

### 1. Install pipeline, end to end

**A. Official market (`dsh-community-market`) install.** The Renderer sends only `sourceRecordId` + `itemId`; the Host resolves the npm identity, requests `https://registry.npmjs.org/<package>/latest`, requires the same package name, an exact stable version and a valid `dsh.bundle.patch`, then calls the official manager's `installBundle` with exact `name@version`, saved exact and activated.
  - `node_modules/dsh-community-market/docs/install-and-uninstall.md:20-25`
  - Deliberate non-gating: repository equality, deprecation metadata, lifecycle scripts, engine ranges, integrity metadata, and provider verification flags do not block the operation — `node_modules/dsh-community-market/docs/install-and-uninstall.md:27`
  - No market-side rollback of its own; a failed install is restored by the manager, everything else by Desktop profile checkpoints — same file `:29`
  - Market source registry on this machine holds two built-in adapters (`market.dsh-1024store-v2` enabled, `market.dshfind-v1` disabled) — `storages/community_market/sources/registry.json:1`

**B. Manager install path.** `installBundle` — `node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts:1048`; per-registry plan loop that restores `package.json`/`pnpm-lock.yaml` between attempts — `index.ts:1107-1111`; the single pnpm call — `index.ts:1117-1120` (`['add', installSpec, '--save-exact'?, '--registry=…']`). Registry-plan fallback and refusal attribution — `index.ts:1123-1137`.

**C. Package operations process.** `execa` runs pnpm with `extendEnv: false`, scrubbed env, piped output, and `killDescendants` for service runs so a lifecycle script cannot outlive pnpm — `node_modules/@deepseek-ai/dsh-plugin-manager/src/operations.ts:381-393`.

**D. Preflight (before pnpm runs).** Each named spec's manifest is resolved and checked; a refusal aborts with exit code 1 and a message that nothing was installed — `operations.ts:361-380`; the refusal record is `IncompatiblePlugin` — `operations.ts:373-377`.

**E. Post-install validation (after pnpm exits 0).** Expected `name@version` must match (`unexpected-package`), the package must declare `dsh.bundle` (`not-bundle`), and every bundle patch must load; failures roll the manifest back — `operations.ts:496-543`; a dependency the run did not touch stays installed but is denied at startup — `operations.ts:504, 538`.

**F. Activation / enable-disable.** Bundle selection is written into the profile manifest and enablement into the patch file, comment-preserving — `node_modules/@deepseek-ai/dsh-plugin-manager/src/patch.ts:25-50`; the plugin tree is then reloaded where HMR runs — `dsh-community-market/docs/install-and-uninstall.md:25`.

**G. Build-script approval.** pnpm's ignored/refused build scripts are ordered into the profile `pnpm-workspace.yaml` `allowBuilds` list by the manager — `node_modules/@deepseek-ai/dsh-plugin-manager/src/build-approval.ts:1, 56-95`.

**H. Observed journal (real run on this box).** `logs/plugin-operations/operations.jsonl` records one `runId` with started/settled pairs per operation: enable `dsh-community-market` (`:1-2`), then **install `@linxin666/dsh-web-all` failed after 63 s** (`:5-6`, `application:"failed"`, `errorCode:"operation-error"`), retried (`:7`), settled at 09:55:36 after **~3 m 54 s** (`:8`). Per-operation pnpm logs live in `profiles/desktop/.plugin-manager/logs/operation-<id>/pnpm.log`.

**I. Why the first attempt failed, verbatim.** `ERR_PNPM_IGNORED_BUILDS Ignored build scripts: cloudflared@0.7.3, cpu-features@0.0.10, ssh2@1.17.0` — `.plugin-manager/logs/operation-dlZpFC/pnpm.log:35`; registry resets/timeouts from `registry.npmmirror.com` — same file `:1-2`.

**J. The successful install ran real native builds.** `cpu-features install$ node-gyp rebuild`, `cloudflared postinstall$ node lib/cloudflared.js bin install` — `.plugin-manager/logs/operation-5FRRHt/pnpm.log:28-31`; node-gyp downloaded Node 24.22.3 headers from nodejs.org and used VS2022 (17.14) plus Python 3.14.4 — same file `:35-47`; the `ssh2` optional crypto binding failed on an undefined `enable_thin_lto` gyp var — `:122-136`; total `Done in 3m 47.6s using pnpm v11.28.5` — `:138`. A supply-chain check line also appears: `Verifying lockfile against supply-chain policies (72 entries)` — `:1-2`.

**K. Where state lives.** `profiles/desktop` holds `package.json` (dependencies + `dsh.profile.bundles`), `cordis.patch.yml`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `node_modules/`, and `.plugin-manager/`, which contains only `logs/operation-*/pnpm.log` — no state, no receipt, no index. Source: directory listing of `profiles/desktop/.plugin-manager`.

### 2. Manifest and compatibility contract

**Read `dsh` keys** (from a real third-party plugin): `dsh.engines.dsh`, `dsh.bundle.patch`, `dsh.client` (`{inject, platform}`) — `profiles/desktop/node_modules/@linxin666/dsh-web-all/package.json:107-118`; plus the `@deepseek-ai/dsh` peer — same file `:119-121`.

**The rule engine.** `engines.dsh` decides alone when present; otherwise every `@deepseek-ai/dsh` or `@deepseek-ai/dsh-*` peer must satisfy; prereleases participate; `workspace:` is legal only in peers — `node_modules/@deepseek-ai/dsh-app-boot/src/plugin-compatibility.ts:55-74, 77-80`; evaluation entry point — `:87`; exemptions are exact `name@version` mapped to exact runtime versions — `:98-99`; the refusal text instructs the user to grant a version exemption — `:115-116`.

**Exemption store** is a separate profile file `compatibility.json`, deliberately not stored in any manifest or patch — `node_modules/@deepseek-ai/dsh-app-boot/src/profile-compatibility.ts:9-10`; a broken file never makes the profile unusable — `:62-77`.

**Version pinning.** All 400+ `@deepseek-ai/*` deps are pinned to the same exact version `0.3.0-rc.1` — `resources/app.asar/package.json:29ff`; private `@agents-anywhere/*` deps are `file:../vendor/*.tgz` tarballs — `resources/app.asar/package.json:20-22`; the market installs with `saveExact` — `node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts:945, 1118` and `dsh-community-market/docs/install-and-uninstall.md:24`.

**What breaks on upgrade.** Since v0.2.1-alpha.3, a declared `engines.dsh` ignores peer ranges entirely, so peers no longer widen a plugin's range; `workspace:` values in `engines.dsh` are incompatible; a non-object `engines` makes the manifest unreadable and the package refused — `node_modules/@deepseek-ai/dsh/docs/upgrade-guide/v0.2.1-alpha.3/plugin-engines-dsh/guide.md:11`.

**Version-exemption workflow is the only remedy for an incompatible plugin**: `plugin_manager` actions `list_version_exemptions` / `set_version_exemption` with `runtimeVersion` and `acceptRisk` — `node_modules/@deepseek-ai/dsh-plugin-manager/src/tools.ts:91-95`.

**Broken-plugin recovery (two independent mechanisms).**
  - Desktop profile checkpoints: `backup(name, reason, healthy)` writes `snapshot.json` (+ `package.json`, `cordis.patch.yml`) — `resources/app.asar/lib/recovery-ByeGlQ7R.js:994-1010`; a checkpoint is taken on a successful start — `:1097`; snapshot validation on restore — `:1201-1202`.
  - Live evidence: `C:\Users\iedalistzz\.dsh\recovery\1797240410217-fbe677c0-affc-4038-a1b8-d3ddb08cb861\snapshot.json:4-12` says `reason:"successful-start"`, `healthy:true`, and hashes `package.json` + `cordis.patch.yml`; that checkpoint's `package.json:6-12` carries **4 bundles** while the live profile carries **12**, so every install after the checkpoint sits outside it until the next successful start.
  - App-boot sanitizer for callers that own shutdown: backs up the patch file and rewrites only the bundle list — `node_modules/@deepseek-ai/dsh-app-boot/src/profile-sanitize.ts:18-33`.
  - Safe mode and restart-to-recovery are Desktop client capabilities — `resources/app.asar/lib/client.js:1280, 1499, 3592-3597`.

### 3. Security and trust model

**Plugins are arbitrary in-process JS.** The loader `import()`s the plugin module into the host realm — `node_modules/@deepseek-ai/cordis-plugin-loader/src/config/tree.ts:245` (`internal.import`), `:248` and `:261` (plain `await import(url)`); no `vm`, realm, or worker isolation appears on that path. The host itself is a spawned Node child of Electron main (`spawn(this.node, …)`) — `resources/app.asar/lib/host-process-Copk9uZX.js:8, 462`. A plugin therefore holds the host process's file, network, and shell capabilities.

**Install-time code execution is unrestricted except for pnpm's allowlist.** `postinstall`/`install` scripts of transitive dependencies executed with node-gyp, MSVC, and Python on this machine — `.plugin-manager/logs/operation-5FRRHt/pnpm.log:28-60`; blocking them is exactly what failed the first attempt — `operation-dlZpFC/pnpm.log:35`; the manager's remedy is to add the packages to `allowBuilds` — `@deepseek-ai/dsh-plugin-manager/src/build-approval.ts:56-95`. The market explicitly does not block on lifecycle scripts or integrity metadata — `dsh-community-market/docs/install-and-uninstall.md:27`.

**What the permission system actually gates: tool calls only.** Presets are a UI over two independent knobs, sandbox mode and approval policy — `node_modules/@deepseek-ai/dsh-permission-presets/src/index.ts:2-7, 65-73`; the defaults are `workspace-write` (with `ask`) and `danger-full-access` (with `ask`) — same file `:208-209`; the blessed per-call preset is `danger-full-access`/`ask` — `:92-93`. Sandbox modes enumerate `read-only`/`workspace-write`/`danger-full-access` and are enforced by the file sandbox on available operations — `node_modules/@deepseek-ai/dsh-sandbox-policy/src/index.ts:65-75, 127-129`; the policy text is about tool operations, not plugin code — same file `:92, 213-253`.
  - Approval policy is only `'ask' | 'never'` — `node_modules/@deepseek-ai/dsh-user-approval/src/index.ts:69`; `never` auto-rejects every ask rather than allowing — `:65, 156-160`.
  - `dsh-authorization` is credential flows (API keys and OAuth records), not tool authorization — `node_modules/@deepseek-ai/dsh-authorization/src/index.ts:9, 118-126`.
  - Neither `dsh-user-approval` nor `dsh-permission-presets` ever inspects a plugin package: a grep of both `src/` trees returns only sandbox/approval/credential identifiers, no `dsh` manifest, bundle, or registry-trust identifiers.

**The one gate that does mention privilege is the model-facing tool.** `plugin_manager` actions require danger-full-access permission or approval for the call — `node_modules/@deepseek-ai/dsh-plugin-manager/src/tools.ts:87-89`; the same tool exposes `acceptRisk` and `approvedBuilds` (build-script consent) — `:95-96`. This gates agent-driven installs. A human clicking Install in the market UI is gated by nothing but the exact-version check.

**Net result.** An installed plugin can use `fs`, `child_process`, and `net`, read `~/.dsh/.credentials.yaml`, and rewrite the profile that loads other plugins. No package signature, publisher key, sandbox, or capability declaration exists; no reviewed install path verifies a signature or provenance of the artifact. Provider-side verification flags exist but are documented as non-blocking — `dsh-community-market/docs/install-and-uninstall.md:27`.

### 4. Runtime and portability facts (measured)

| Fact | Value | Evidence |
|---|---|---|
| Electron | 44.11.5 | `logs/desktop-next.log:1` (`run.start` with `"electron":"44.11.5"`) |
| Node (host) | 24.22.3 | same line (`"node":"v24.22.3"`); `resources/runtime/x64/primary-runtime/runtime.json:7` |
| Declared engine | `node: ^24.22.3` | `resources/app.asar/package.json:16` |
| Embedded Python | 3.12.14 | `runtime.json:6` |
| Embedded pnpm | 11.28.5 | `runtime.json:8`; confirmed at `operation-5FRRHt/pnpm.log:138` |
| dsh runtime version | 0.3.0-rc.1 | `logs/desktop-next.log:1`; `resources/app.asar/package.json:29` |
| Desktop version | 2.0.27-next (exe 2.0.27.0) | `resources/app.asar/package.json:3`; `DSH NEXT.exe` VersionInfo |
| Install footprint | 1388.9 MB / 8,997 files | measured over `F:\Tool\dsh\DSH NEXT` |
| app.asar (packed) | 378,731,833 B | measured; 40,942 packed entries = 350.3 MB |
| app.asar.unpacked | 402.7 MB / 2,726 files | measured; 2,704 unpacked entries = 402.0 MB |
| Payload inside asar | 43,646 files / 753 MB declared | asar header walk (packed 350.3 + unpacked 402.0) |
| `~/.dsh` profile data | 675.4 MB / 9,493 files | measured |
| Non-native `@deepseek-ai` packages (largest) | `dsh-experimental-inspector` 23.2 MB; `@deepseek-ai/dsh` 9.7 MB (incl. its 141 KB docs) | asar header walk |
| Largest shipped natives | `@deepseek-ai/libreoffice-kit-win32-x64` 189.8 MB; `@dataiku/uv-win32-x64` 45.3 MB; `@agents-anywhere/dsh-bridge-next` 26.1 MB; `@trycua/cua-driver-win32-x64-msvc` 24.7 MB; `meshcall-router-win32-x64` 23.7 MB; `sherpa-onnx-win-x64` 22.1 MB; `pnpm` 20.4 MB; `@img/sharp-win32-x64` 18.9 MB | asar header walk |

Native and platform packages present as real binaries: `node-pty`, `koffi`, `meshcall-router-win32-x64`, `sherpa-onnx-node` + `sherpa-onnx-win-x64`, `quickjs-wasi`, `node-addon-require-builtin-win32-x64-msvc`, `@trycua/*`, `@img/sharp-win32-x64`, `@deepseek-ai/libreoffice-kit-win32-x64` — `resources/app.asar.unpacked/node_modules` listing; `bin/`, `prebuilds.json`, `program/`, `licenses/` inside the LibreOffice kit — asar tree.

Windows-only evidence: the install ran `node-gyp … msvs`, VS2022, `System Windows_NT 10.0.26300`, `win32 | x64` — `operation-5FRRHt/pnpm.log:34, 45-47, 128`. Cross-platform parity is `to verify`; the shipped runtime declares `platform: win32`, `arch: x64` only — `runtime.json:3-4`.

---

## Licensing / upstream availability

**Licenses proven by reading the files.**

| Component | License | Evidence |
|---|---|---|
| Desktop shell | MIT | `resources/app.asar/package.json:7` (repo `anywhere-labs/deepseek-harness-desktop`, `:10`) |
| Core `@deepseek-ai/dsh` | MIT, Copyright (c) 2026 DeepSeek | `node_modules/@deepseek-ai/dsh/LICENSE:1-3` |
| `@deepseek-ai/dsh-app-boot` | MIT | `node_modules/@deepseek-ai/dsh-app-boot/LICENSE:1-3` |
| Third-party suite `@linxin666/dsh-web-all` | Apache-2.0 | `profiles/desktop/node_modules/@linxin666/dsh-web-all/package.json:122`; `@linxin666/dsh-agents/LICENSE:1` = Apache License Version 2.0 |
| Transitive `@deepseek-ai/cosmokit`, `@deepseek-ai/schemastery` | LICENSE files shipped | `profiles/desktop/node_modules/@deepseek-ai/{cosmokit,schemastery}/LICENSE` |

**Redistribution constraints a competitor inherits.**
  - No copyleft (GPL/AGPL/LGPL) text was found in the reviewed set: shell and core are MIT, the bundled third-party suite is Apache-2.0. MIT requires preserving the copyright and permission text; Apache-2.0 additionally requires shipping the license, carrying any `NOTICE` text, and adds a patent grant plus a trademark clause. `to verify`: whether `@linxin666/*` ships a `NOTICE` file (none observed under `profiles/desktop/node_modules/@linxin666/dsh-web-all`).
  - Electron's own notices must be redistributed verbatim: `LICENSE.electron.txt` and `LICENSES.chromium.html` (20.5 MB), both measured in `F:\Tool\dsh\DSH NEXT`.
  - The LibreOffice payload (`@deepseek-ai/libreoffice-kit-win32-x64`, 189.8 MB) carries its own `licenses/` tree inside the package — asar tree of `node_modules/@deepseek-ai/libreoffice-kit-win32-x64/{bin,licenses,package.json,prebuilds.json,program,sources}`. LibreOffice is MPL-2.0 and LGPL in combination, so this component needs its own attribution pass before redistribution — `to verify` which files its `licenses/` tree actually contains.

**Publishability: what a third party could `pnpm add` today.**
  - `@linxin666/*` are public registry packages: the profile installed them by name from `registry.npmmirror.com` — `operation-dlZpFC/pnpm.log:1-2` (`GET https://registry.npmmirror.com/@linxin666%2Fdsh-web-all`), `operation-5FRRHt/pnpm.log:6-12` (`GET …/ws`, `…/ssh2`, `…/cloudflared`); the importer spec is semver `^0.4.26` — `profiles/desktop/pnpm-lock.yaml:9-13`; declared repo `github.com/zhu1090093659/dsh-web` — `@linxin666/dsh-web-all/package.json:130-133`.
  - Core `@deepseek-ai/*` are publish-intent packages: every reviewed `@deepseek-ai` manifest carries `"publishConfig": { "access": "public" }` and a `github.com/deepseek-ai/deepseek-harness` repository — `node_modules/@deepseek-ai/dsh-app-boot/package.json:4-6`. Actual public presence of `@deepseek-ai/dsh@0.3.0-rc.1` on npm could not be confirmed from this machine: every registry probe failed because egress is blocked in this session — `to verify` with `pnpm view @deepseek-ai/dsh versions` on a networked host.
  - App-bundled only, not `pnpm add`-able by a third party: the whole `@agents-anywhere/*` set, which ships as `file:../vendor/*.tgz` private tarballs — `resources/app.asar/package.json:20-22`; and `dshmarket`, `dsh-community-market`, and the `@deepseek-ai/dsh-experimental-*` bundles, which exist only inside the asar (`node_modules/dshmarket/`, `node_modules/dsh-community-market/`) and appear in no profile dependency.
  - Plugin IPC reality: a plugin's `@deepseek-ai/dsh` peer is satisfied by the host app and never installed from a registry — the profile lockfile's `importers` section lists only `@linxin666/dsh-web-all` — `profiles/desktop/pnpm-lock.yaml:7-13`; the profile's own `@deepseek-ai/` directory contains only the transitive `cosmokit` and `schemastery`. Plugin development therefore requires the host runtime the app ships, which makes the ecosystem app-bound — `to verify` for a public `dsh` CLI install path.

---

## Extension points

1. `plugin_manager` tool: `list_plugins`, `list_bundles`, `set_plugin`, `set_bundle`, `install_bundle`, `remove_bundle`, `list_version_exemptions`, `set_version_exemption`; `danger-full-access`-gated, with `approvedBuilds` and `acceptRisk` — `@deepseek-ai/dsh-plugin-manager/src/tools.ts:87-99`.
2. Host API consumed by both markets: `listBundles`, `installBundle`, `updateBundle`, `removeBundle`, `listVersions`, `setBundleEnabled` — `dsh-community-market/docs/install-and-uninstall.md:24, 44-56`.
3. Manifest contract: `dsh.engines.dsh`, `dsh.bundle.patch`, `dsh.client.{inject,platform}` — `@linxin666/dsh-web-all/package.json:107-118`; nested component packages are also validated — `dsh-plugin-manager/src/operations.ts:522`.
4. Catalog provider contract with swappable adapters plus JSON schemas — `node_modules/dsh-community-market/docs/catalog-provider-contract.md`, `docs/schemas/catalog-*.schema.json`; two built-in adapters registered in `storages/community_market/sources/registry.json:1`.
5. Profile patch layer: a top-level YAML array of entries with id-targeted overrides, disables, inserts, and `!!js` expressions — `profiles/desktop/cordis.patch.yml:1-3`, composed by app-boot (`composeEntries`, `loadOverlayPatches`) — `dsh-plugin-manager/src/operations.ts:11`.
6. Compatibility exemptions: `compatibility.json` exact `name@version` to runtime versions — `@deepseek-ai/dsh-app-boot/src/profile-compatibility.ts:10`.
7. Client plugin surfaces: `dsh.client` injections with `dsh-host-plugin-inventory`, `dsh-plugin-detail`, and `dsh-experimental-plugin-market-bundle` for listing and market packaging.

---

## Weaknesses (observed)

1. No artifact trust chain: no signature or publisher key on the install path; the market checks name consistency, exact version, and presence of `dsh.bundle.patch`, and explicitly ignores integrity metadata and lifecycle scripts — `dsh-community-market/docs/install-and-uninstall.md:22-27`.
2. Install-time arbitrary code execution: `postinstall` runs unconfined with MSVC, node-gyp, and Python — `operation-5FRRHt/pnpm.log:28-60`; the only barrier is pnpm's allowlist, and the product's remedy is to grant `allowBuilds` — `build-approval.ts:56-95`.
3. Runtime arbitrary code execution: plugins are `import()`ed into the host process — `cordis-plugin-loader/src/config/tree.ts:245-261`; no capability manifest, no sandbox, no per-plugin fs/net/shell scope.
4. The permission system is orthogonal to plugins: presets and approval gate tool calls — `dsh-permission-presets/src/index.ts:2-7`, `dsh-sandbox-policy/src/index.ts:65-75`; a human-driven market install is ungated, and the `plugin_manager` danger-full-access gate applies only to the agent path — `dsh-plugin-manager/src/tools.ts:89`.
5. Install is slow and failure-prone by construction: 3 m 47.6 s for one plugin — `operation-5FRRHt/pnpm.log:138`; the first attempt died on `ERR_PNPM_IGNORED_BUILDS` — `operation-dlZpFC/pnpm.log:35`; registry resets and undici connect timeouts — `pnpm.log:6-17`; a hard-linked global pnpm store is an undeclared dependency — `operation-dlZpFC/pnpm.log:17-19`.
6. Registration of state is thin: `.plugin-manager/` holds only logs, and `operations.jsonl` records no failure code beyond `operation-error` — `logs/plugin-operations/operations.jsonl:6`.
7. Version semantics are rigid: every core package is pinned to one exact `0.3.0-rc.1` — `resources/app.asar/package.json:29ff` — and `engines.dsh` suppresses peer ranges — `plugin-engines-dsh/guide.md:11`, so a plugin authored for an older line is refused rather than degraded.
8. The recovery window is coarse: checkpoints exist only at successful start — `lib/recovery-ByeGlQ7R.js:1097` — so installs made after the last start (4 to 12 bundles on this box) are unprotected until a restart.
9. Footprint: 1389 MB install, 378 MB asar plus 403 MB unpacked, of which LibreOffice is 190 MB and uv 45 MB, plus a 129.5 MB per-profile `node_modules` for a single plugin.

---

## Gap list for a competing product

Severity: S1 blocks trust or adoption, S2 serious product/ops cost, S3 polish. Type: safety, product, performance. `to verify` marks what this session could not prove.

| # | Gap | Sev | Type | Evidence |
|---|---|---|---|---|
| 1 | No package signature, publisher identity, or transparency log for plugins | S1 | safety | `dsh-community-market/docs/install-and-uninstall.md:22-27` |
| 2 | No runtime capability model: a plugin gets the user's full fs, net, and shell | S1 | safety | `cordis-plugin-loader/src/config/tree.ts:245-261`; `lib/host-process-Copk9uZX.js:462` |
| 3 | No install-script quarantine; granting `allowBuilds` is the product's answer | S1 | safety | `operation-5FRRHt/pnpm.log:28-60`; `build-approval.ts:56-95` |
| 4 | Permission presets gate tool calls only, never plugin code | S1 | safety | `dsh-permission-presets/src/index.ts:2-7`; `dsh-sandbox-policy/src/index.ts:65-75` |
| 5 | Market ignores integrity metadata and engine ranges at install time | S1 | safety | `install-and-uninstall.md:27` |
| 6 | Permission prompts exist only on the agent path, not on the human Install path | S2 | safety | `dsh-plugin-manager/src/tools.ts:89` |
| 7 | Install latency: 3 m 47 s for a 51-package plugin; no resumable or parallel installer, and progress is raw pnpm text | S1 | performance | `operation-5FRRHt/pnpm.log:138`; `operation-dlZpFC/pnpm.log:3-30` |
| 8 | Build-script policy surfaces as a generic install failure with `operation-error` only | S1 | product | `operations.jsonl:6`; `operation-dlZpFC/pnpm.log:35` |
| 9 | No install receipt or lockfile of record beyond a shared `pnpm-lock.yaml`; the state directory holds logs only | S2 | product | `profiles/desktop/.plugin-manager` listing |
| 10 | Coarse rollback: a snapshot only at successful start, so post-start installs are unprotected | S1 | product | `lib/recovery-ByeGlQ7R.js:1097`; `.dsh/recovery/*/snapshot.json:5` |
| 11 | Lockstep exact pinning of 413 packages to `0.3.0-rc.1`; no independent core upgrade path | S2 | product | `resources/app.asar/package.json:29ff` |
| 12 | `engines.dsh` kills peer-range compatibility and forces per-version exemptions | S2 | product | `plugin-engines-dsh/guide.md:11`; `plugin-compatibility.ts:55-74` |
| 13 | 1389 MB install; 378 MB asar plus 403 MB unpacked; 190 MB LibreOffice and 45 MB uv | S1 | performance | measured; asar header walk |
| 14 | 129.5 MB per-profile `node_modules` for one plugin; a global hard-linked pnpm store is an undeclared dependency | S2 | performance | profile `node_modules` measured; `operation-dlZpFC/pnpm.log:17-19` |
| 15 | Runtime payload is Windows x64 only; cross-platform support unproven | S2 | product | `runtime.json:3-4`; `operation-5FRRHt/pnpm.log:128` |
| 16 | Two competing market front-ends (`dsh-community-market` official, `dshmarket` Desktop-bundled third-party) with different trust behavior | S2 | product | asar tree; `install-and-uninstall.md:45` |
| 17 | Public npm availability of `@deepseek-ai/dsh` unconfirmed, so plugin authors depend on the shipped host runtime | S1 | product | `dsh-app-boot/package.json:4-6`; `pnpm-lock.yaml:7-13`; `to verify` |
| 18 | No per-plugin resource limits (CPU, memory, disk) and no per-plugin data or secret scoping | S2 | safety | `to verify`; `dsh-authorization/src/index.ts:9` covers credentials only |
| 19 | `plugin_manager` gives an agent install, remove, and enable power over the whole profile once `danger-full-access` is granted | S2 | safety | `tools.ts:87-99` |
| 20 | Recovery and repair UX is Desktop-only (`safeMode`, `restartToRecovery`), absent from the market and CLI surfaces | S3 | product | `lib/client.js:1280, 1499, 3592-3597` |
| 21 | Apache-2.0 suite, the LibreOffice kit, and Electron notices all need correct redistribution, and no license manifest ships | S2 | product | `@linxin666/dsh-web-all/package.json:122`; `LICENSES.chromium.html`; `to verify` |

---

## What we must replicate

1. One write path: a single manager owns `package.json`, `pnpm-lock.yaml`, and the patch file, and markets call it instead of running pnpm — `install-and-uninstall.md:24, 29`; `dsh-plugin-manager/src/index.ts:1048-1138`.
2. A preflight plus post-flight compatibility gate with an exact-version exemption escape hatch — `plugin-compatibility.ts:87`; `profile-compatibility.ts:10`; `operations.ts:361-380, 496-543`.
3. Saved-exact installs with manifest and lockfile rollback between registry attempts — `index.ts:1107-1111, 1118`.
4. Comment-preserving patch editing so user config survives plugin toggles — `patch.ts:25-50`.
5. Profile checkpoints on successful start plus a separate sanitize path for a wedged boot — `lib/recovery-ByeGlQ7R.js:994-1010, 1097`; `profile-sanitize.ts:18-33`.
6. A two-knob permission UX (sandbox mode plus approval policy) presented as a presets table — `dsh-permission-presets/src/index.ts:65-73, 201-209`.
7. A normalized catalog provider contract with adapters, so any market can be swapped in — `dsh-community-market/docs/catalog-provider-contract.md`; `docs/schemas/catalog-*.schema.json`.
8. Explicit build-script consent recorded in the profile's `pnpm-workspace.yaml` — `build-approval.ts:56-95`.

---

## Where to innovate

1. Signed, verifiable plugin artifacts: publisher keys plus detached signatures over the tarball digest, verified before unpack, and a transparency log from publisher to package. Nothing on the current path does this — `install-and-uninstall.md:27` is the counter-evidence.
2. Capability-declared plugins executed out of process: a `dsh.capabilities` manifest (`fs.read`/`fs.write` roots, `net.egress`, `shell`, `secrets`) enforced by a brokered RPC host instead of `import()` — `cordis-plugin-loader/src/config/tree.ts:245-261`.
3. Install-script sandbox: run `postinstall` in a restricted token or container under a declared build allowlist, instead of today's grant-`allowBuilds`-or-fail binary — `build-approval.ts:56-95`.
4. Real install receipts: a per-plugin journal with artifact digest, resolved dependency graph, build decisions, and one-click revert to any prior generation (today: one shared lockfile and a start-time checkpoint).
5. Incremental, resumable, parallel installs with content-addressed per-plugin stores; the measured 3 m 47 s single-package install — `operation-5FRRHt/pnpm.log:138` — is the baseline to beat.
6. Footprint as a feature: split the core JS packages (tens of MB) from optional native payloads (LibreOffice 190 MB, uv 45 MB, cua 25 MB, sherpa 22 MB) and install them on demand; today all of it sits in a 378 MB asar plus a 403 MB unpacked tree.
7. Version tolerance instead of exact pins: compatibility by declared surface descriptors rather than lockstep `0.3.0-rc.1` — `resources/app.asar/package.json:29ff`; `plugin-engines-dsh/guide.md:11`.
8. Market UX with an impact preview: the market already issues a one-shot `previewId` confirmation — `install-and-uninstall.md:23-25` — so extend it into a human-readable report of scripts to run, capabilities requested, files written, and native code compiled.
9. Per-plugin secrets and data scoping: a plugin-scoped credential namespace instead of a single `~/.dsh/.credentials.yaml` every plugin can read — `dsh-authorization/src/index.ts:9, 118-126`.
10. A license and NOTICE manifest emitted at install time from package licenses (MIT, Apache-2.0, LibreOffice, Electron) so redistribution is provable rather than manual.

---

## Open items (`to verify`)

- Public npm presence and the exact version list for `@deepseek-ai/dsh*`: network egress is blocked in this session, so every registry probe failed.
- Whether `@linxin666/*` ships a `NOTICE` file (Apache-2.0 section 4(d)).
- Which license files the `libreoffice-kit-win32-x64` `licenses/` tree actually contains.
- Whether any provider-side verification (the `dshfind` or `1024store` adapter) surfaces warnings that the install path then ignores — `install-and-uninstall.md:27` says provider flags do not block.
- Cross-platform packaging: the shipped runtime declares `win32`/`x64` only — `runtime.json:3-4`.