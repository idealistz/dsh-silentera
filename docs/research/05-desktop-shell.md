# 05 · Desktop shell — how dsh-desktop-next 2.0.27-next is built

Scope: the shipped Electron shell in `resources/app.asar` (F:\Tool\dsh\DSH NEXT). All `file:line`
citations are relative to the asar root unless a path is absolute. Live state comes from
`C:\Users\iedalistzz\.dsh`. Items marked *to verify* were not proven from shipped artifacts.

Method: the asar is a real 378,731,833-byte Electron archive (`Get-Item` Mode `-a----`), but the
harness `read` tool resolves exact paths inside it, so every citation below is a real file read at
a real line. Header-parsing the archive confirmed the shipped tree: 43,646 files, of which only
88 sit under `lib/`, `build/`, `scripts/` or the root (the rest is `node_modules`).

## 1 · Overview

- Package: `dsh-desktop-next`, version `2.0.27-next`, `private: true`, ESM, `main: lib/main.js`
  (package.json:2-14). The whole main process is ONE bundled file, `lib/main.js` (463,109 bytes,
  11,446 lines) plus ~15 hashed chunks (`lib/recovery-*.js`, `lib/desktop-runtime-*.js`,
  `lib/host-process-*.js`, `lib/webserver.js`, `lib/host.js`, `lib/preload-app.cjs`…).
- Shape: **two processes and one private protocol.**
  1. Electron main (`lib/main.js`) owns windows, tray, menu, protocol, preload bridges, profiles,
     recovery, updates and the tray/settings UI (`lib/native-ui`).
  2. A Node-mode child — `lib/host.js`, spawned through Electron with `ELECTRON_RUN_AS_NODE` —
     composes the profile and runs the real DSH Cordis loader (`host.js:696-1025`).
  3. The renderer never sees HTTP directly: it loads `dsh-app://app/`, and the main process serves
     the static web frontend from `@deepseek-ai/dsh-web-frontend` and proxies everything else to
     the loopback host with the host-issued cookie plus a native-access token (main.js:10697-10709).
- The shell contributes no DSH product logic: 413 published `@deepseek-ai/*` packages ship in
  `node_modules` at `0.3.0-rc.1` (package.json:23-230), including `dsh-app-boot`,
  `dsh-official-bundles`, `dsh-host-webserver`, `dsh-web-frontend`, `dsh-plugin-manager`.
  Its own `dsh` manifest marks it a *bundle* whose patch is `./cordis.patch.yml` (package.json:251-282).
- Version identity used by the updater: bundle identifier `ai.deepseek.dsh.desktop.next`, manifest
  name `dsh-desktop-next`, and the embedded SemVer (main.js:405-411).

## 2 · Boot sequence (process start → first painted window)

1. **Integrity / elevation guards.** `lowIntegrityAtStartup` shows an error box and `app.exit(1)`;
   `deElevateAtStartup` relaunches a non-elevated copy and the elevated one exits (main.js:8414-8431).
2. **Package-manager policy + install root.** `applyDesktopPackageManagerPolicy` sets
   `pnpm_config_minimum_release_age=0`, `pnpm_config_update_notifier=false`,
   `YARN_NPM_MINIMAL_AGE_GATE=0` for every descendant (main.js:8432; bundled-pnpm-*.js:24-28);
   `root = dirname(NEXT_PACKAGE)` = the app directory (main.js:8433).
3. **Data location.** `DSH_DESKTOP_NEXT_HOME` overrides, else `readDataDirectory(locationRoot)`
   (main.js:8435-8440); the home is `%USERPROFILE%\.dsh` on this machine. `dsh` CLI arguments and
   the displayless restart are handled before any window exists (main.js:8441-8446).
4. **userData / sessionData redirection.** `app.setName('DSH NEXT')`, `userData = <home>\electron-user-data`
   (safe mode uses a disposable `<home>\electron-user-data\safe-mode` subtree) (main.js:8448-8502).
5. **Single-instance lock.** `claimDesktopSingleInstance(app, focusOwner)` — `requestSingleInstanceLock()`,
   `app.quit()` on loss, `second-instance` routes a later launch to `openMain()` (or `--next-background`
   is ignored), and an installer-quit argv quits instead (main.js:766-783, called at 8471-8477).
6. **Privileged scheme.** `protocol.registerSchemesAsPrivileged([{ scheme: 'dsh-app', privileges:
   { standard, secure, supportFetchAPI, corsEnabled, stream, codeCache } }])` (main.js:8503-8513).
7. **Runtime assembly.** `webRoot = dirname(resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))`
   (main.js:8567), crash reporter (8576-8585), embedded account page preload
   `lib/preload-platform-account.cjs` (8594), bundled payload
   `resources/runtime/<arch>/primary-runtime` (8596), then `new NextDesktopRuntime({home, root,
   primaryRuntime, executable, addresses: desktopLanAddresses(), certificate: createLanHttpsCertificate,
   onFailure → recovery, …})` (8604-8690).
8. **Native desktop.** Locale/theme/window-state stores at `<home>` (`desktop-locale.json`,
   `desktop-theme.json`, `desktop-window-state.json`) (main.js:8498-8500); `NativeDesktop` owns the
   Tray (`new Tray(...)`, click = show) and builds the application menu with Electron roles
   (`toggleDevTools`, `resetZoom`, `zoomIn`, `zoomOut`, `togglefullscreen`) (main.js:2868-2920,
   1080-1124).
9. **`app.whenReady()` → `main()`.** `powerMonitor.shutdown` tracking, renderer evidence sampler,
   desktop shortcuts, `confirmDataDirectory()` gate (main.js:10662-10688).
10. **Sessions and protocol handlers.** `session.fromPartition('dsh-shell')` denies every permission
    request/check and every download (main.js:10689-10696); on that partition
    `dsh-app://shell/index.html` serves the settings/recovery/onboarding UI from `lib/native-ui` with a
    strict CSP (`default-src 'self'`…) (10697-10702); globally `dsh-app://app/` serves the web frontend
    (`/`, `/index.html`, `/assets/*`, favicon, manifest) and otherwise forwards to the host
    (10703-10709; `serveWebDocument`/`forwardWebRequest` in web-document-*.js:64-191).
11. **IPC registration.** ~60 handlers/receivers are installed here: `boot`, `rendererStatus`,
    `rendererDiagnostic`, `failed`, `state`, `cloud*`, `setup-onboarding`, `settingsOpen/Take`,
    `browser*`, `permission*`, `windowFullscreen`, `windowsAppearance`, `windowsMenu`, `locale`,
    `material`, `command`, shared-texture import/release, platform page open/bounds/close
    (main.js:10711-11124, 5274-5280).
12. **Start the host, then open the window.** `runtime.start()` is fired and `openMain()` runs unless
    `--next-background` with a live tray; `activate` and `window-all-closed` are wired
    (main.js:11126-11136).
13. **Window creation.** `createWindow('preload-app.cjs', primary=true)` (main.js:9162-9206):
    1280×840, min 800×580, `show:false`, title `DSH NEXT`, Windows `titleBarStyle:'hidden'` with a
    transparent `titleBarOverlay` (h 40), macOS `hiddenInset` + traffic-light position + vibrancy,
    and `webPreferences: { preload: <root>/lib/preload-app.cjs, contextIsolation: true, sandbox: true,
    nodeIntegration: false, webviewTag: true }` (9198-9205). Window state is restored/fitted and
    persisted with a 250 ms debounce (9124-9161, 9268-9279); close either hides to tray
    (`closeToTray`) or quits (9268-9277); navigation outside `dsh-app://app/` is denied and handed to
    `shell.openExternal` (9294-9309).
14. **Load and first paint.** `openMain` → `loadMainDocument` → `loadURL('dsh-app://app/')`
    (`APP_URL`, browser-guests-*.js:41) at main.js:9504/9540; `ready-to-show` shows and focuses the
    window (9246-9251). The document itself paints from the static frontend, so the window appears
    before the host is ready.
15. **Renderer handshake.** The preload exposes `dshDesktopBoot.ready()` (preload-app.cjs:820-829),
    which invokes `IPC.boot`; the main handler awaits `runtime.startup` and returns
    `{ injections, streamBaseUrl, documentId, profile, diagnosticLevel }`, rejecting a superseded
    document or a recovery-mode start (main.js:10711-10726). The renderer then mounts the DSH web app
    and opens its stream/socket against `streamBaseUrl`.
16. **Completion / failure.** `did-fail-load`, `preload-error`, `render-process-gone` and a renderer
    heartbeat feed `NextRendererRecovery`, which reloads then escalates to the shell recovery page
    (main.js:9472-9531, 9506-9527).

## 3 · How the shell starts the DSH host (host/port, entry, trustedHosts)

- **Entry.** `DesktopHostProcess` spawns `process.execPath` as Node with IPC, and the shell overrides
  the default entry with `<root>/lib/host.js` (host-process-*.js:461-481; override passed at
  desktop-runtime-*.js:2662). argv = `--expose-internals`, `--max-http-header-size=<MAX_HEADER_BYTES>`,
  `[--inspect=127.0.0.1:<port>]`, `entry`, `runtimeDir`, `projectDir`, `primaryRuntime`,
  `[pnpmEntry, nodeBinDir]`, `[--frame-receiver-path <node>]`; cwd = the profile directory;
  `stdio: ignore/pipe/pipe/ipc` (host-process-*.js:462-481). Environment (desktop-runtime-*.js:2648-2658):
  `DSH_HOME`, `DSH_NEXT_NATIVE_TOKEN` (32 random bytes), `DSH_NEXT_PREFERENCES` (JSON),
  `DSH_NEXT_TRUSTED_HOSTS` (JSON array of `desktopLanAddresses()`), `DSH_NEXT_SYSTEM_PROXY`, and in
  safe mode `DSH_SAFE_MODE=1`, `DSH_TELEMETRY_DISABLED=1`. argv[2..4] and `process.send` are required
  (host.js:698-702).
- **Which webserver row runs.** `host.cordis.patch.yml` disables the upstream `webserver` row and
  inserts `desktop-next-webserver` (`name: dsh-desktop-next/webserver`, `inject: [webStartup]`,
  `config: {host: 127.0.0.1, port: 0}`) plus `desktop-next-startup-entries`. That implementation is
  `lib/webserver.js:27` — a subclass of `@deepseek-ai/dsh-host-webserver` that adds
  `permits()`/`permitsFetch()` browser-access gating, `/api` RPC route accounting and `registerUpgrade`
  (webserver.js:40-107, 137-160).
- **Port.** Default `port: 0` = ephemeral loopback (desktop-contract-*.js:11), and the CLI is also
  passed `--no-open --port <preferences.port>` (host.js:783-787). Each host start rewrites
  `<profile>/desktop-next.runtime.patch.json` with `{id: desktop-next-webserver, config: {host:
  '127.0.0.1', port: preferences.port}}`, `{id: connection, config: {trustedHosts}}` and (when a
  primary runtime resolved) the `workspace-dependencies` + `skill-office` rows (host.js:735-756). Live
  example: `desktop-next.runtime.patch.json` carries `port: 0` and `trustedHosts: ['192.168.0.181']`.
- **Ready handshake.** The child answers `{type:'ready', url: hostLaunchUrl(ctx, 'http://127.0.0.1:' +
  ctx.webServer.port), injections: webIndexInjections(ctx)}` (host.js:1007-1011) after asserting the
  core services exist (997-1002). The shell refuses anything that is not loopback HTTP
  (desktop-runtime-*.js:2692-2693), requires `injections`, and exchanges the URL for a cookie via
  `authenticateWebHost(url, nativeToken)` — a 303 plus `set-cookie` (web-document-*.js:87-101)
  (desktop-runtime-*.js:2695). It then attaches the LAN HTTPS front, and records a recovery
  checkpoint (2706-2719). Every forwarded request carries the cookie plus `x-dsh-desktop-renderer:
  <token>` (main.js:5114, 10979).
- **trustedHosts semantics.** The connection row is defined in
  `node_modules/@deepseek-ai/dsh-web-app/cordis.patch.yml:263-272`: `id: connection`, `name:
  '@deepseek-ai/dsh-client-connection'`, `trustedHosts: !!js ctx.webStartup.trustedHosts`, with the
  comment that *every API request and upgrade passes the loopback, listener-bind, or trustedHosts
  policy*. So the desktop's `DSH_NEXT_TRUSTED_HOSTS` is exactly the set of extra `Host` names the
  gateway will serve: the machine's LAN addresses, recomputed per start.

## 4 · Profile pipeline

**Where profiles live.** `$DSH_HOME/profiles/<name>` (`recovery-*.js:474-483` `NextProfiles.directory`).
`DEFAULT_PROFILE = 'desktop'` (desktop-contract-*.js:3). The active choice is
`$DSH_HOME/desktop-next.json` `{version:1, active}` (`recovery-*.js:484-495`); the live file resolves to
`desktop`. Names are validated (`profileName`, 448-451) and each of home/root/dir must be a real
directory, not a symlink (477-482).

**Create / ensure / select.**
- `create(name)` → `initProfile(dir, WEB_BUNDLES)` (`recovery-*.js:536-548`); `ensure(name)` also
  repairs an existing manifest: strips a legacy `dsh-desktop-next` bundle after backing it up, migrates
  features, schedule rows and retired/renamed bundles (`recovery-*.js:518-566`).
- `initProfile` is delegated to `@deepseek-ai/dsh-app-boot` (`profile.ts:227-246`): it writes
  `package.json` `{name: dsh-profile-<dir>, private: true, dependencies: {}, dsh.profile.bundles}`,
  an empty `<profile>/cordis.patch.yml` and `pnpm-workspace.yaml` with `nodeLinker: hoisted`,
  `autoInstallPeers: false`. A live profile adds `allowBuilds` (cloudflared, cpu-features, ssh2).
- `selectable(name)` is a pure read: manifest `dsh.profile.bundles` must be a string array containing
  every `PROFILE_TEMPLATES.web.bundles` entry, and features must parse (`recovery-*.js:497-505`).
- `list()` = directories under `profiles/` holding a `package.json` (506-517).

**What `dsh.profile.bundles` means at runtime.** A bundle is an npm package whose manifest declares
`"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }` (one file or an ordered list). The loader
applies each bundle's patch list *in bundle order* over an empty entry list, then the profile's own
`cordis.patch.yml`, then the launcher's `--patch` layers (`@deepseek-ai/dsh-app-boot/src/profile.ts:5-14`,
`bundlePatchFiles` 48-60). The profile's `cordis.yml` is therefore literally `[]` — the live file says so
in its own comment. Bundle names resolve from the installation first, then the profile's
`node_modules` (`profile.ts:16-20`); a bundle whose package or patch cannot be resolved is dropped with
a recorded reason (`skippedBundles`, `profile.ts:98`; logged by `recordSkippedBundles`, host.js:733).
Live `profiles/desktop/package.json` lists 12 bundles: `@deepseek-ai/dsh-base`, `dsh-web-app`, four
`@agents-anywhere` rows, `dsh-community-market`, `@linxin666/dsh-web-all`, and four experimental bundles
(oar, cua, voice-input, forge).

**Desktop layer inside the profile tree.** `loadNextProfile` (recovery-*.js:889-918) runs
`loadProfileDirectory`, retires stale link projections and on-demand bundles installed for another DSH
release, ensures `<home>/profiles/node_modules/dsh-desktop-next` is a junction to the installation
(905-908), then pushes an extra layer `dsh-desktop-next` whose patch is the shell's own
`<root>/cordis.patch.yml` (910-915). That patch inserts `desktop-next-capabilities`,
`desktop-im-telegram`, `computer-use` rows and disables upstream `desktop-product-telemetry` +
`product-analytics`. `readNextProfilePatches` recomposes that layer on every manager/HMR read and also
rewrites `<profile>/desktop-next.cordis.patch.json` for the Agents Anywhere bridge (952-973, 919-930).
The host then applies three patch files on top of the tree (host.js:772-782, 778-782):
`<runtimeDir>/host.cordis.patch.yml`, `<profile>/desktop-next.cordis.patch.json`,
`<profile>/desktop-next.runtime.patch.json`.

**pnpm: when it runs, and what is cached.** The boot path runs **no** `pnpm install`:
- the spawn happens only from `DesktopHostProcess` for the host itself (host-process-*.js:462), and a
  scan of every `@deepseek-ai/dsh-app-boot` source file found no `child_process` use at all;
- the only pnpm runs are (a) the official plugin manager's install/remove, which receives the
  launcher's invocation through `desktopPnpm` (`extensions-*.js:992-1001`; `bundledPnpmInvocation` =
  `node --expose-internals <unpacked pnpm.mjs> --config.minimumReleaseAge=0` with
  `ELECTRON_RUN_AS_NODE=1` and a `scripts/node-bin` PATH prefix, bundled-pnpm-*.js:61-75;
  `dsh-plugin-manager` shells `pnpm view`/`add` with that invocation — lib/index.js:540, README:52-70),
  and (b) offline pruning of on-demand bundles installed for a previous release, bounded at 30 s
  (`recovery-*.js:877-884`, `ON_DEMAND_REMOVAL_TIMEOUT_MS = 3e4` at 421).
- **Caching is pnpm's, not the shell's.** The result lives in the profile: `pnpm-lock.yaml` (24 KB
  live), `node_modules/.pnpm` + `node_modules/.modules.yaml`, plus the shared pnpm store; every
  per-run log is kept under `<profile>/.plugin-manager/logs/<operation>/pnpm.log` (two live logs,
  13 KB and 2 KB). Bundle resolution reads installed manifests each time (`readProfilePlugins`,
  `@deepseek-ai/dsh-app-boot/src/profile-plugins.ts:65-78`), so there is no extra install-state cache.
- Activation is not installation: toggling a bundle only rewrites `dsh.profile.bundles` under a file
  lock after a backup, without touching pnpm (`recovery-*.js:1150-1167`).

**Recovery for a broken profile.** `NextRecovery` (`recovery-*.js:987-1175`):
- `backup(name, reason, healthy)` snapshots `package.json`, `cordis.patch.yml`,
  `desktop-next.features.json` into `$DSH_HOME/recovery/<timestamp>-<uuid>/` with
  `snapshot.json` `{version, profile, created, reason, healthy, files:{name:{sha256}|null}}`
  (975-1013). Live sample: `reason: successful-start`, `healthy: true`, sha256 for two files.
- `checkpoint(name)` writes one `successful-start` snapshot per new configuration and is called after a
  successful host start (desktop-runtime-*.js:2716-2719; recovery-*.js:1088-1098).
- `checkpoints()` keeps the latest three restorable healthy backups; `restore(name, id)` re-reads them
  under `<profile>/lock`, refuses a checksum mismatch, backs up the current files as `before-rollback`,
  and rewrites/deletes the three files (1015-1028, 1099-1118). `repairBackup` exposes the last
  `before-profile-repair` backup as an undo entry (1029-1043).
- `factoryReset` backs the home up before resetting (1168-1175+).
- Parallel safety nets: Safe Mode uses a disposable userData tree and sweeps stale ones
  (main.js:8458-8496); the shell keeps a renderer-recovery reload ladder and a shell recovery page
  (9506-9531, 9331-9407); the host reports `fatal` with a formatted diagnostic and exit code 1
  (host.js:1026-1038).

## 5 · Renderer: window, preload bridge, IPC and security posture

**How the window loads the web UI.** `dsh-app://app/` is a *standard, secure* scheme served by the main
process, not a file URL and not an embedded HTTP server (main.js:8503-8513, 10703). Static frontend
files come from the resolved `@deepseek-ai/dsh-web-frontend` dist directory (8567, 10706); every other
path is proxied to the host with the cookie and the native token, and `set-cookie`/`host` are stripped
from the reply (web-document-*.js:103-110, 133-169). DevTools is only the Electron `toggleDevTools`
menu role (main.js:1091-1093); no devtools automation exists. Zoom is likewise only the menu roles
`resetZoom`/`zoomIn`/`zoomOut` (1096-1106) — there is no persisted zoom factor (`getZoomFactor` appears
only to scale a context menu position, 11103-11108). Theme: `nativeTheme` + a per-profile theme store
(`desktop-theme.json`), pushed to the page as `material`/`windowsAppearance`/`native-theme-set`
messages (8877-8891, 1101-1124, preload-app.cjs:567-575, 531).

**Security posture (main window).** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`,
`webviewTag: true` (primary window only) (main.js:9198-9205). The embedded account/platform window is
`sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false`
with an in-memory partition that denies all permissions, device permissions, display media and
downloads (main.js:5261-5269, 5191-5211). The settings/recovery shell window uses partition `dsh-shell`
with the same all-deny session policy (10689-10696). Every handler re-derives trust:
`assertSender(event, owner, origin)` requires the sender to be that window's `webContents`, the frame to
be the main frame, and the frame URL to start with `dsh-app://app/` (main.js:9074-9075; 34 call sites);
subframe permissions are limited to an allow-list with `appOrigin()` gating (4802-4834). There is
deliberately **no generic IPC bridge** (preload-app.cjs:739).

**Exact renderer surface.** Nothing below is reachable except through these fixed objects:

| world / member | channels | evidence |
| --- | --- | --- |
| `__DSH_LOCALE__`{read,onChange} | `locale-read`, `locale` | preload-app.cjs:577-580 |
| `dshOnboarding`{setActive} | `setup-onboarding` | 764-769 |
| `dshDesktopSetup`{read,dismissAccount} | `setup-onboarding` | 770-776 |
| `desktopNext.renderer`{profile,report,diagnostic,diagnosticLevel,onDiagnosticLevel} | `renderer-status`, `renderer-diagnostic`, `diagnostic-level` | 777-791 |
| `desktopNext.permissions`{query,request,settings} | `permission-query`, `-request`, `-settings` | 590-597 |
| `desktopNext.cloud`{snapshot,subscribe,refresh,dismiss,track} | `cloud-snapshot/-changed/-refresh/-dismiss/-track` | 793-806 |
| `desktopNext`{state,browserLinks,command,onOpenSettings} | `state`, `browser-links`, `command`, `settings-open`/`-take` | 807-810, 607-617 |
| `dshDesktop`{protocolVersion:1,textures,browser,shortcuts,fileActions,fileDrag} | `shared-texture*`, `browser-acquire/-release/-open-requested`, `shortcuts-*`, `dsh-desktop:file-save`, `clipboard-image-read`, `file-drag-*` | 812-819, 697-735 |
| `dshDesktopBoot`{ready,failed} | `boot`, `failed` | 820-829 |
| `__DSH_DIRECTORY_PICKER__`{pick} | `directory` | 830 |
| `dshPlatform`{open,setBounds,close} | `dsh-platform:open/-bounds/-close` | 831-835, main.js:5274-5280 |
| `__DSH_HOST_PATHS__`{pathFor} | none (Electron `webUtils`) | 836 |
| shell window `desktopNext`{state,browserLinks,command,permission*} | `state`, `browser-links`, `command`, `permission-*` | preload-shell.cjs:61-67 |

Channel families: `dsh-next:*` (36 names, the Next-native map, browser-guests-*.js:4-40; registered in
main.js), `dsh-desktop:*` (the upstream-compatible map for file actions, native drag, shortcuts, shared
texture, and the `updates-channel-*` group; main.js:1748-1790,
upstream-family-*.js:848-850, 1306-1310), `dsh-platform:*` (5 channels for the embedded account page).
Six figures of the boot contract travel in the single `boot` reply (injections, streamBaseUrl,
documentId, profile, diagnosticLevel), so the renderer needs no host knowledge of its own.

## 6 · Distribution

- **Shipped layout** (`F:\Tool\dsh\DSH NEXT`): `DSH NEXT.exe` (246,710,784 B), `resources/app.asar`
  (378,731,833 B), `resources/app.asar.unpacked` (native addons that cannot load from an archive:
  `node-pty`, `koffi`, `sharp`/`img`, `sherpa-onnx`, `meshcall-router`, `ubjs`, `quickjs-wasi`,
  `pnpm`, `@vscode/ripgrep`, `@trycua`, `@earendil-works`…), `resources/runtime/x64/primary-runtime`
  (bundled Python/uv/Office payload), `resources/elevate.exe`, `resources/app-update.yml`,
  `locales/` (55 Chromium `.pak` files), uninstaller + `LICENSE*`/`*.pak` Chromium assets.
- **No builder configuration ships.** The asar root holds only `package.json`, `cordis.patch.yml`,
  `host.cordis.patch.yml`, `desktop-runtime.json` (11.8 MB runtime manifest), `build/` (icons only —
  `<app-icon|app-icon-dark|classic/*>.{ico,png}`), and `scripts/node-bin/{node,node.cmd}`. There is no
  `electron-builder.yml`, no entitlements file and no notarization artifact in the shipped tree; the
  packaging config lives in the repo (`github.com/anywhere-labs/deepseek-harness-desktop`, directory
  `dsh-desktop-next` per package.json:8-12) — *to verify*.
- **app-update.yml** (shipped): `owner: anywhere-labs`, `repo: deepseek-harness-desktop`,
  `provider: github`, `updaterCacheDirName: dsh-desktop-next-updater`. **Nothing reads it:** scanning
  all `lib/*.js` and `lib/*.cjs` for `app-update-y`/`electron-updater`/`electron-builder` returns zero
  hits, and `electron-updater` is not a dependency. It is a leftover of the upstream packaging.
- **The real updater is in-house.** `checkForDesktopUpdate` GETs a fixed service
  `https://www.dshdesktop.cn/api/desktop/version` with `X-DSH-Desktop-Version`, `X-DSH-Desktop-Channel`
  and the desktop installation id, `cache: no-store`, `redirect: error`, strict SemVer compare, and an
  optional expected installer SHA-256 per arch (main.js:6309-6313, 6340-6398, 6699). The manual
  download page is `https://github.com/anywhere-labs/dsh-desktop/releases` (2736). Handoff
  `NextUpdateInstaller`: on Windows it verifies the installer's `ProductName == 'DSH NEXT'` and
  `ProductVersion == version` via `Get-Item … VersionInfo` before running it (409-443); on macOS it
  `codesign --verify --deep --strict` the installed bundle, mounts the DMG, swaps the `.app` with
  `ditto`, strips `com.apple.quarantine`, and relaunches with `--updated` (377-404, 455-470). The
  installer only runs inside `completeShutdown` so the app is already stopped (11263-11283).
- **Signing / notarization evidence:** the installed `DSH NEXT.exe` reports `Status: NotSigned` with no
  signer certificate (`Get-AuthenticodeSignature`), so the Windows build is unsigned and carries no
  Authenticode timestamp. macOS signing/notarization cannot be checked here — the update path merely
  *assumes* a valid signature exists on the developer's build (*to verify*).
- **Languages / locales:** 55 Chromium locale packs; app-level locale is a `desktop-locale.json` file
  in the home plus a `NativeLocaleStore` per profile, resolved at start (main.js:8498, 9356-9357); native strings are
  bilingual `zh`/`en` only, chosen by `language()` from the preferred system languages (8587-8591);
  the web UI's own translations come from `@deepseek-ai/dsh-client-locale`, not from the shell.
- **What a re-packaged shell must reproduce:** (1) an asar whose root keeps `lib/` (main, preloads,
  host entry, `native-ui`, `native/*.node`), `package.json`, the two patch YAMLs and
  `desktop-runtime.json`; (2) `app.asar.unpacked` for native addons and `pnpm`, because the shell
  resolves every one of them through `unpackedPath()` (recovery-*.js:271-274, bundled-pnpm-*.js:53-55);
  (3) `resources/runtime/<arch>/primary-runtime`; (4) the privileged `dsh-app` scheme, otherwise the
  whole protocol/preload/origin model collapses; (5) the version identity trio used by the updater.

## 7 · Remote control and mobile pairing

- **The shell ships no tunnel or QR code.** Scanning all `lib/*.js` for `cloudflared`, `ssh2`,
  `qrcode`, `remote-web-ui` or `relay-bridge` returns zero hits. What the shell does contribute is the
  reachability envelope: `browserAccess` and `networkExposure` preferences (desktop-contract-*.js:9-10),
  the LAN address list handed to the host as `trustedHosts`, and the LAN HTTPS front with a
  self-signed certificate sealed by `safeStorage` (main.js:8633-8644, desktop-runtime-*.js:2641-2645,
  2706-2715).
- **`remote-web-ui-registry\desktop.json`** (`{"id": "7bbd5c54018d5490", "secret": …}`) is the *relay
  identity* of the installed remote-control plugin: *`relay-registry` persists the relay ID and secret
  under `$DSH_HOME/remote-web-ui-registry/<profile>.json`*, and the historical directory/state names
  (`remote-web-ui-registry/`, `remote-web-ui-relay-bridge.json`, both present live) are kept deliberately
  (`@linxin666/dsh-remote-bridge/README.md:246,258`). The shell never writes them.
- **Where the code lives:** a third-party profile bundle, `@linxin666/dsh-remote-bridge@0.4.26`, installed
  into the profile by pnpm and shipped through `@linxin666/dsh-web-all` (live `pnpm-lock.yaml:133,499-515`).
  Its runtime dependencies are exactly the pairing/tunnel stack: `cloudflared 0.7.3`, `qrcode.react 4.2.0`,
  `ssh2 1.17.0` (lockfile:279,380,396; `allowBuilds` in the profile's `pnpm-workspace.yaml`).
- **Flow (plugin-owned).** One WebSocket at `/ios/v1` registered as an exact upgrade route on the host's
  webserver; one-time bootstrap token minted on a loopback-only route plus a P-256 challenge-response
  that mints revocable device tokens, carried as `Authorization: Bearer` or `?token=` on the upgrade
  (README:15,33,180). The QR encodes `{token, url}` with `wss://<origin>/ios/v1?token=…` (README:209) and
  is reachable from Settings → Remote Connection and from a sidebar QR button (README:34,187). Public
  reachability is Cloudflare quick/named tunnels that target the plugin's own ingress gate — never the
  harness `webServer` port — with exponential backoff, orphan reaping and ingress re-sync
  (README:246-255).
- **What mobile pairing therefore requires of a shell:** the plugin must be installable and mountable
  (i.e. a real profile with `dsh.profile.bundles` + pnpm-capable install path), `browserAccess` on, a
  reachable origin (loopback, a `trustedHosts` LAN name, or the tunnel), the registry id/secret file, and
  the host's single port. A leaner shell that omits a profile manager or blocks LAN Host names breaks
  pairing entirely.

## 8 · Verdict — minimal viable shell

**A. The shell MUST own (nothing published does this for it):**

| # | Obligation | Evidence |
| --- | --- | --- |
| 1 | Single-instance lock, second-instance routing, installer-quit argv | main.js:766-783, 8471 |
| 2 | Data root resolution, `userData`/`sessionData` redirect, safe-mode subtree | main.js:8433-8502 |
| 3 | `dsh-app` privileged scheme + two protocol handlers (static frontend, host proxy) + cookie/token injection | main.js:8503-8513, 10697-10709; web-document-*.js:64-191 |
| 4 | `BrowserWindow` with `contextIsolation/sandbox/no nodeIntegration`, preload path, window-state persistence, `ready-to-show` | main.js:9162-9251, 9124-9161 |
| 5 | The preload contract (11 worlds above) and per-handler sender/origin assertion | preload-app.cjs:577-836; main.js:9074-9075 |
| 6 | Host supervisor: Node-mode spawn with IPC, ready/fatal/memory/shutdown protocol, loopback+injection validation, token→cookie exchange, startup timeout, restart | host-process-*.js:459-520; desktop-runtime-*.js:2680-2720 |
| 7 | Profile manager: create/select/ensure/migrate, snapshot + restore + repair undo | recovery-*.js:468-1167 |
| 8 | Per-start patch composition and host env (`DSH_*`) | host.js:723-789, 1007-1011 |
| 9 | Quit discipline: confirmation, hide, dispose, host stop, 5 s bound, exit code, installer handoff | main.js:11199-11330 (7382), host.js:803-820 |
| 10 | Auto-update: version check, download with digest, installer identity verification, relaunch | main.js:6309-6398, 344-470, 11263-11290 |
| 11 | Theme/locale/material sync and at least one native surface (menu or tray) | main.js:8498-8500, 8877-8891, 1080-1124, 2868-2920 |

**B. It can delegate (published npm, do not reimplement):**

- `@deepseek-ai/dsh-app-boot` — `initProfile`, `loadProfileDirectory`, `readProfilePatches`,
  `reconcileProfilePlugins`, `readProfilePlugins`, `sanitizeProfile`. This is the entire profile
  composition engine the shell calls.
- `@deepseek-ai/dsh-official-bundles` — `PROFILE_TEMPLATES` / `RETIRED_BUNDLES` (the shell only imports
  them, recovery-*.js:418, upstream-family import list).
- `@deepseek-ai/dsh-host-webserver` (+ `dsh-host-authentication-token`, `dsh-client-connection`) — bind,
  routing, `/api`, upgrades, Host-header policy, cookie auth. The shell adds only its browser-access
  filter (`lib/webserver.js`).
- `@deepseek-ai/dsh-web-frontend` — the entire web UI, addressed over the private scheme.
- `@deepseek-ai/dsh-plugin-manager` — plugin inventory, install/remove/inspect, `pnpm view`/`add` with
  the launcher-supplied invocation (bundled-pnpm-*.js:61-75).
- The 400-odd remaining `@deepseek-ai/dsh-*` capability packages (agent loop, sessions, sandbox, exec,
  terminal, IM, office, CUA…) — all product logic, none of it the shell's.
- Portable glue that could ship as packages instead of in the shell: the ~1,042-line `lib/host.js` host
  entry (a `@deepseek-ai/dsh-desktop-host` already exists as the supervisor's *default* entry name,
  host-process-*.js:461), `lib/preload-app.cjs` + the channel constants, and `dsh-native-windows`
  helpers (`koffi` Win32 elevation/ACL code, main.js:7689-8301) which overlap
  `@deepseek-ai/dsh-sandbox-windows-acl`.

**C. Numerical minimum:** 2 processes, 1 privileged scheme, 2 windows (app + one shell surface), 1 host
  child, 1 profile directory, ~14 IPC members (boot/renderer/state/permission/locale/theme/menu/
  directory/platform) versus the 47 distinct channels the application preload uses today, and 1 update feed.

## 9 · Droppable bloat (a leaner product can cut all of this)

| Cut | Why it is droppable | Evidence |
| --- | --- |
| Shared-texture / frame-forwarding GPU path (native addons `shared-texture-hop`, `shared-texture-ingress`, `frame-forwarding`) | exists only to stream Office/embedded frames cross-process; needs Windows-only `.node` files and ~900 lines | main.js:1337-2261, `lib/native/win32-x64/*.node`, `textures` wiring 8603-8608 |
| Computer Use / CUA and the experimental bundles | mounts a whole registry realm and is disabled by default | `cordis.patch.yml` (root), profile bundles list |
| Onboarding + embedded account/Platform view | one-time flows with their own window, partition, preload and 6 channels | main.js:5140-5569, 764-776 (preloads) |
| Cloud experiments + telemetry | product-analytics experiments for one vendor, 5 IPC members | main.js:5674-6306, `desktop-product-telemetry` disabled in root patch |
| Windows material/elevation/koffi Win32 layer | cosmetic caption colours + de-elevation relaunch | main.js:2825-3037, 7689-8301, 9176-9197 |
| `app-update.yml`, macOS installer scripting, portable-Linux updater, update-channel UI | the feed file is unread; the real feed is the HTTP endpoint; macOS/portable code is unreachable on a Windows-only or re-plated product | zero readers of `app-update.yml`; main.js:7157, 377-470, 1748-1790 |
| Compatibility archaeology: link-projection removal, dsh 0.1.5 orphan sweeps, retired/renamed bundle tables, `dsh-desktop-next` bundle stripping, `.bak` patch moves | repairs artifacts only older DSH releases created | recovery-*.js:216-225, 865-884, 448-566, 762-785 |
| Displayless mode (no window, `ssh -L` banner) | server use case, not a desktop shell's | main.js:4251-4281, 11143-11198 |
| Platform sign-in popup window | only the official account plugin needs it | main.js:5140-5260, 5282-5569 |
| Tray + `closeToTray` + double-click | convenience only; a menu or in-window settings entry replaces it | main.js:2868-2920, 9268-9277 |
| 27 of the 47 channels (`browser*`, `cloud*`, `shared-texture*`, `updates-channel*`, `windowsAppearance`, `material`, `windowsMenu`, `setup-onboarding`, `settingsTake`) | each exists for exactly one cuttable feature | preload-app.cjs:577-836, browser-guests-*.js:4-40 |
| Remote control / mobile pairing (as a *shell* obligation) | already plugin-owned; a shell that drops it only loses phone access, not correctness | §7 above |

## 10 · Open points (*to verify*)

1. Electron-builder configuration, signing certificates and macOS notarization live in the repo,
   not in the shipped tree; only the Windows `NotSigned` result is proven here.
2. Nothing proved that `app-update.yml` is read by any non-shell component (e.g. a platform installer);
   the shipped scan covered `lib/` only.
3. `desktop-runtime.json` (11.8 MB) was identified as the runtime payload manifest by path and size, not
   by reading its reader.
