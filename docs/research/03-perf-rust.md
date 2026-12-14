# 03 — Where DSH actually spends CPU / time / IO, and Rust-rewrite ROI

Audited from shipped source inside `app.asar` (TypeScript `src/` ships for every `@deepseek-ai` package) plus measured artifacts in `C:\Users\iedalistzz\.dsh` (logs, session logs, bundle sizes). No benchmark was run; every number below is either a shipped-source-implied shape or a measured artifact.

## Overview

### O1. The ceiling: local code is ~1% of wall clock (the single most important number)

Decoded one full session log (my own audit session, 782 events) and summed consecutive event deltas by transition type:

| Transition | n | total | share of span |
|---|---|---|---|
| `step/start -> assistant/message` (model latency) | 63 | 543.4 s | **85.7%** |
| `job/registered -> job/settled` (background bash/subagent work) | 31 | 72.6 s | **11.4%** |
| `step/end -> step/start` (harness turn bookkeeping) | 64 | 4.0 s | 0.6% |
| `tool/ptc-dispatch-start -> tool/ptc-dispatch` | 154 | 2.2 s | 0.3% |
| `tool/call -> tool/ptc-dispatch-start` | 64 | 1.9 s | 0.3% |
| `tool/ptc-dispatch -> tool/result` | 64 | 0.9 s | 0.1% |
| **model-ish total** | | **550.6 s** | **86.8%** |
| **in-harness tool total** | | **6.7 s** | **1.0%** |

Span 634 s, 64 tool calls, 192 PTC dispatches. Consequence: even an infinitely fast local core would remove at most ~1% of this session's wall clock; a 2x speedup of local code buys ~0.5%. This is the number every ROI row below is judged against.

### O2. Measured facts (cheap, verified)

| Fact | Value | Source |
|---|---|---|
| `app.asar` size | 378,731,833 B (361 MiB) | `Get-Item resources\app.asar` |
| `app.asar.unpacked` | 2,726 files, 422,211,745 B | `Get-ChildItem -Recurse` |
| asar file/dir count | 43,646 files / 7,506 dirs | asar header parse |
| shipped packages | 413 `@deepseek-ai/*`; 348 top-level `node_modules` entries | `dsh-research/asar-index.json` |
| session logs | 6 files, 356,215 B at audit start, **all `.jsonl.zstd`** | `C:\Users\iedalistzz\.dsh\sessions` |
| one session decoded | 1,908,278 B -> 9,122,713 B text (782 events, ratio 4.8:1) | decoded in-memory with `node:zlib` |
| boot: run.start -> host.start.start | 21.45 s (icon/shortcut phase in between) | `logs/desktop-next.log:1,11` |
| boot: host process spawn -> ready | 6.71 s (`09:26:43.176` -> `09:26:49.887`) | `logs/desktop-next.log:13,18` |
| boot: `host.start.complete` `durationMs` | 7,515 ms | `logs/desktop-next.log:22` |
| boot: plugins | 66 loaded, `observedMs` 3084, slowest 1454 ms + 1444 ms | `logs/desktop-next.log:19` |
| plugin registry | 240 entries, 210 enabled+active, 0 failed | `logs/desktop-next.log:20` |
| renderer ready | `09:26:52.452` = 9.75 s after `run.start` | `logs/desktop-next.log:26` |
| host event-loop stalls | 7 windows, worst delay **2671 ms**, utilization peak 0.3395 | `logs/desktop-next.log:31,66,90,99,108,113,169` |

### O3. Integration shapes used in the ranking

(a) keep JS · (b) `@napi-rs/napi` addon (ABI-coupled to Electron 44.11.5 / Node 24.22.3, rebuilt per Electron upgrade) · (c) sidecar process on a typed protocol (no ABI coupling). Facts that decide which shape is even reachable:

- The tree already ships six native/wasm dependencies — **the proven pattern is (c)/(b) at leaf level, never a rewritten core**: `node-pty` (`node_modules/node-pty/build/Release`), `sharp` (`node_modules/@img/sharp-win32-x64`), `koffi` (`node_modules/@koromix/koffi-win32-x64`), `sherpa-onnx-node` + `sherpa-onnx-win-x64`, `quickjs-wasi` (`node_modules/quickjs-wasi/quickjs.wasm`), `@agents-anywhere/dsh-bridge-next/node_modules/meshcall-router-win32-x64`.
- `@napi-rs/lightningcss` is **not in this bundle** (`to verify` whether it exists in other builds); the shipped css pipeline is whatever the renderer bundler produced.
- There IS a real cross-process seam: `@deepseek-ai/dsh-exec-host-ssh` starts "a stdio execution process on the destination through OpenSSH" — `@deepseek-ai/dsh-exec-host-ssh/src/index.ts:2-4`. So the exec-host/fs service interfaces are already spoken by an out-of-process program over a byte stream. A native sidecar that serves `fs`+`subprocess` behind that seam needs no ABI coupling.
- The Typert `@Remote` seam (`@deepseek-ai/dsh-typert-protocol/src/index.ts:2-4`) is "Remote decorators and explicit Gateway bindings backed by versioned descriptors carried on decorated class prototypes" with a Connection endpoint grammar (`:24-31`). It is **Host<->browser-client wiring** (the Gateway is the WebSocket mux, see E9), not a language-neutral IDL: descriptors are produced by reflection over decorated TS class prototypes. A sidecar can speak the *exec-host* protocol; it cannot host the Cordis service graph. `to verify` the exact descriptor wire format if a native Gateway client is ever wanted.
- `@deepseek-ai/dsh-lazy-require/src/index.ts:13-19` caches `createRequire(...)` per specifier, i.e. native deps (sharp, koffi) are already loaded on first use, not at boot.

## Evidence per claim

### E1. Session persistence: open + write + **fsync per batch**, zstd frames, generation rotation

What the code does. Each durable append opens the log with `a`, writes the compressed batch, then calls `handle.sync()`, then closes:

- `@deepseek-ai/dsh-session-persistence-jsonl/src/index.ts:1552` `open(path, 'a')`, `:1563` `handle.writeFile(content)`, `:1564` `await handle.sync()`, `:1575` close in `finally`.
- Batch encoding: `:1527-1530` `encodeEventBatch` -> `compressZstdFrame(body)` when `compression === 'zstd'`; default is zstd (`:82` `DEFAULT_COMPRESSION: JsonlCompression = 'zstd'`).
- Compression is Node's native zstd with a checksum flag: `src/zstd.ts:111-112` `zstdCompressAsync(input, CHECKSUM_OPTIONS)`, options at `:18-20` (`ZSTD_c_checksumFlag: 1`).
- Frames are self-describing so the reader can scan them: `src/zstd.ts:48` `scanZstdFrames`, magic at `:15`.
- Materialization (`:1400-1417`) is temp-write + fsync + publish, split per platform; Windows goes through FFI: `:1464-1482` `materializeWin32` -> `src/win32.ts:56-57` `koffi.load('kernel32.dll')`, `ensureDurableDirectoryWin32` / `publishNewFileWin32` (`src/win32.ts:53` comment: "Load the small Win32 API lazily so non-Windows processes never load Koffi").
- Damage repair truncates and fsyncs (`:1589-1598`).

Cost shape: **per-persist-batch** = 1 file open + `stat` + 1 compressed frame + 1 write + 1 **fsync** + close. The fsync is the dominant term on NTFS (typically ~0.2-1 ms on SSD, more on Windows Defender-filtered paths). Frequency is dictated by the checkpoint policy:

- `@deepseek-ai/dsh-session-checkpoint-policy/src/index.ts:2-4`: "Semantic durability checkpoints for model requests, top-level tool dispatch, …", `:53-58`: model calls checkpoint the logged request before adapter dispatch, top-level tool calls checkpoint their recorded call before the tool body. So ≈ **1 durable append + fsync per model request and per top-level tool call** (`:22-27` fail-closed).
- Projection checkpoints are a separate persistent document per session: `@deepseek-ai/dsh-session-projection-cache/src/index.ts:3-5` ("checkpoints of every persisted Session state, one record per session on the `session_projcache` domain — the shipped json backend stores one document per session").

Measured: 64 top-level tool calls in my session, total in-harness tool time 6.7 s — i.e. **~14 ms per tool call including its durable append** (O1). Rust win: would shave part of a ~14 ms step that is already 1% of wall clock. **Not worth it.** The profitable change is behavioural (coalesce fsync across a step, or `FILE_FLAG_WRITE_THROUGH` batching), not a language change.

### E2. Session open / projection + timeline rebuild

What the code does. Opening a stored log = read the file, scan zstd frames, decode the prefix, validate, then drive projections from the last checkpoint:

- `src/index.ts:1099` `readZstdPrefix`, decode loop `:1114-1134` with a **500 ms yield budget** (`:88 ZSTD_DECODE_YIELD_INTERVAL_MS = 500`) so long decodes don't monopolise the event loop; torn-tail recovery `:1143-1173`.
- `@deepseek-ai/dsh-session-projection/src/index.ts:133` documents the checkpoint contract ("the old-checkpoint suffix replay matches full replay"); registration/replay machinery at `:315-365`, snapshots at `:211-213`.
- Registry of units: `:567`, `:620-623`, `:658`, `:689` iterate all registered units; four units are registered by the token meter alone (E4).

Cost shape: **per-session-open**, O(events) decode (native zstd) + O(events-since-checkpoint) JS replay × number of projection units. At the audited dataset (9.1 MB / 782 events worst case) this is tens of ms; it grows linearly with transcript length, and the constant per event is JS object churn across ~4-8 projection cells.

Rust verdict: only interesting if transcripts grow into hundreds of MB. Then the cost concentrates in (i) native zstd (already native) and (ii) per-event JS replay — the latter is exactly what a **(c) sidecar** could own: a separate process reading the log and emitting a typed projection snapshot. Impact medium, effort high, confidence medium — and it is the one row where a native engine has a real algorithmic story (streaming, incremental, no GC).

### E3. Session search / query: per-session cold open, cache-bounded — not one giant scan per keystroke

What the code does. `@deepseek-ai/dsh-session-query/src/index.ts:98` states "Exact reads, filters, and traces are backend-independent concrete behavior"; the corpus resolver lists persisted sessions then resolves ids one at a time:

- `src/corpus.ts:65` `listPersisted(persistence, signal)`, `:108` `.find(snapshot => snapshot.header.id === sessionId)`, `:148-213` resolve loop over `unresolved` ids calling `resolvePersisted` sequentially.
- Full logs are borrowed per call only: `src/corpus.ts:133` "Full logs are borrowed only for that call and never retained by the batch"; `src/cold-read.ts:40` `persistence.open(sessionId, 'read', options)`.
- A prepared-session cache bounds the cost: `src/index.ts:127-136` `preparedSessionCacheSize` with `SESSION_QUERY_DEFAULT_PREPARED_SESSION_CACHE_SIZE`, feeding `SessionObservationReader` (`:136`).
- Filtering is applied as JS predicates: `:59-63` `filterSessionEventDocuments` / `filterSessionResults`.

Cost shape: **per-query** = O(list) header reads (cheap: prefix decode) + O(selected sessions) cold open + O(documents) JS filter. It does **not** decode every session body for every query, but a cache miss on a long session costs a full decode+replay (E2). At 6 session files (O2) this is irrelevant today; at thousands of sessions the O(list) header scan is the scaling term (each header read is a file open + zstd prefix decode).

Rust verdict: the scan itself is IO-bound and already native (zstd). The filter predicates over parsed JSON documents are the JS term — but they are bounded by the cache and by `maxSearchResults` (`@deepseek-ai/dsh-tool-session-query/src/index.ts:134`). Not a Rust win; an index (the `session-query-sqlite` plugin already exists in the bundle) is the cheaper answer.

### E4. Token meter / tokenizer: a fixed heuristic, not a tokenizer

- `@deepseek-ai/dsh-token-meter/src/estimate.ts:13` `const CHARS_PER_TOKEN = 4`, `:16 BLOCK_OVERHEAD = 4`, `:19 ROLE_OVERHEAD = 4`.
- Per block it **JSON.stringifies** to price structure: `:29-35` `BLOCK_OVERHEAD + Math.ceil(JSON.stringify(block).length / CHARS_PER_TOKEN)` (images price their reference, `:30-33`).
- Replay-aware folding: `src/index.ts:2` "Single replay-aware token-meter service", per-session state in a `WeakMap` (`:93`), four projection registrations (`:104-107`), driven by `ctx.on('session/event')` (`:109-111`).

Cost shape: **per-event during replay + per-message when composing a request** = O(content bytes) `JSON.stringify` in V8's C++ implementation. There is no BPE/encoding work at all, so there is nothing for Rust to accelerate except `JSON.stringify`, which is already native. **Not a Rust win.** (If exact tokenization is ever added, that is a different task — a native tokenizer would then be the shape-(b)/(c) candidate, and `@deepseek-ai/dsh-compaction-image-offload`/compaction already treat pricing as pluggable.)

### E5. Markdown + diff rendering: incremental parse, viewport-gated highlighting

- Renderer entry: `@deepseek-ai/dsh-client-ui-primitives/src/client/markdown/MarkdownText.tsx:2` "Untrusted assistant-Markdown renderer over the direct mdast pipeline", `:18` `IncrementalMarkdownParser`, `:19` `parseGfm`/`parseGfmWithMath`.
- Incremental strategy: `.../markdown/incremental.ts:2-16` "Incremental block-level markdown parsing for an append-only text stream… re-parses only the source tail"; frontier rule at `:34-36` ("Trailing blocks kept unstable"). So per streamed delta the cost is O(tail), not O(document).
- Parser is micromark/mdast + GFM + math: `.../markdown/parse.ts:13-17` (`mdast-util-from-markdown`, `mdast-util-gfm`, `micromark-extension-gfm`, custom `math`, `cjkFriendlyStrong`).
- Syntax highlighting is shiki core with the **JavaScript regex engine** (not oniguruma wasm), created synchronously at module scope, grammars lazy: `.../markdown/highlight.ts:21-23` (`createHighlighterCoreSync`, `createJavaScriptRegexEngine`), `:12` "imported lazily and registered the first time such a language is requested", fallback to plain text while loading (`:15`); viewport gating in `.../useViewportHighlighting.ts`.
- Diff fences are line-parsed, not diffed: `.../diff-fence.ts:1` "Unified-diff row parsing and per-file body tokenization for markdown fences", `:15-16` language test. No LCS/Myers anywhere in the renderer.

Cost shape: **per-render / per-stream-delta** in the Electron renderer process. Bounded by the incremental frontier and by viewport-gated highlighting. The one real inefficiency is `createJavaScriptRegexEngine` (shiki's slow engine) for every highlighted line — swapping that to a native tokenizer is a **shape (b)** candidate, but its blast radius is bundle size + a rebuild per Electron upgrade, and it competes with React render cost, which is not measured here (`to verify` renderer profile).

### E6. grep / glob: ripgrep **subprocess**, packaged binary — already the native answer

- `@deepseek-ai/dsh-util-ripgrep/src/index.ts:1` "Packaged ripgrep resolution and subprocess execution"; `:14-21` `resolveRgPath()` resolves `-rg.exe` sidecar for single-file runtimes, else `(await import('@vscode/ripgrep')).rgPath`; `:10-11` "No system executable or remote fallback is used"; execution through the Subprocess seam (`:4` imports `SubprocessSpawnSpec`).
- `glob` is ripgrep with a constructed argv, not a JS walk: `@deepseek-ai/dsh-tool-fs-search/src/glob.ts:5-6` "with a plain argv vector — this module owns the model-facing schema, argument validation, argv construction, result parsing"; `:30-35` two negated `--glob`s prune `.git` during traversal; cap `:26 GLOB_MAX_RESULTS = 100`.
- Fuzzy *name* search is in-process JS: `@deepseek-ai/dsh-util-text-search/src/index.ts:24` `fuzzysort`, with prepared keys (`:104-110`) and an explicit cache-growth guard (`:200`).

Cost shape: **per-tool-call** = one process spawn + rg scan (native, parallel). Spawn cost is the only JS-adjacent term and it is Windows process creation, not JS. **Do not rewrite**: rg is already Rust, and the wrapper only builds argv.

### E7. fs backend: chokidar watchers + koffi Win32 security descriptors

- `@deepseek-ai/dsh-fs-local/src/index.ts:11` `import { watch } from 'chokidar'`, `:59-69` `watch(target)` -> `watch(root, …)` with `watcher.on('all', …)` (per-target OS watcher, one per watched root).
- Atomic replace needs Windows security descriptors through FFI: `src/win32.ts:2` "Windows security-descriptor helpers for atomic local-file replacement. Koffi loads lazily so", `:48-50` `koffi.load('advapi32.dll')` + `koffi.load('kernel32.dll')`.
- Read/write primitives delegated: `:29-30` `readByteWindow`, `streamWholeText`, `fileOperations` from `@deepseek-ai/dsh-util-file-operations`.

Cost shape: **per-tool-call** (O(file bytes) streaming copy) + **per-watch-event** (chokidar coalescing in JS). The Syscall path is native already; koffi is already FFI. A Rust fs backend would duplicate the OS and add an IPC hop. **Not a Rust win** — except the read-copy path if profiling ever shows big-file copies dominating (`to verify`).

### E8. PTY / shell spawn: node-pty (native ConPTY) + xterm-headless emulation

- PTY implementation is native: `@deepseek-ai/dsh-subprocess-local/src/terminal.ts:1` "Local node-pty terminal-process implementation for the subprocess seam", `:6` `import type { IDisposable, IPty } from 'node-pty'`; binary at `node_modules/node-pty/build/Release`.
- The interactive terminal plugin does **not** spawn a PTY per keystroke — it emulates: `@deepseek-ai/dsh-terminal-bash/package.json` deps `@xterm/headless` + `@deepseek-ai/dsh-pwsh-local`; `@deepseek-ai/dsh-subprocess-local/src/windows-job.ts` + `windows-inspector.ts` own job-object lifecycle for cleanup.
- Spawn latency is dominated by Windows process creation + PowerShell/pwsh startup, i.e. by the shell binary, not by the harness. `pwsh` resolution: `@deepseek-ai/dsh-pwsh-local/src/resolve.ts`.

Cost shape: **per-spawn** (tens of ms, shell-dependent) + **per-output-chunk** JS stream plumbing. Rust cannot improve Windows process creation. **Not a Rust win.**

### E9. Webserver / transport: node:http + upgrade routes + WebSocket mux with JSON frames

- `@deepseek-ai/dsh-host-webserver/src/index.ts:15` `createServer` from `node:http`, `:17` `createSecureServer` (https), `:24` `compression` middleware, `:70-78` upgrade dispatch (`'webserver/upgrade'`), `:121` "Owns the full response lifecycle (may hold the response open, e.g. SSE)", `:193` compression default `'none'`.
- The client-facing stream is a **WebSocket mux**: `@deepseek-ai/dsh-api-gateway/src/index.ts:4` "streams use the Gateway-owned WebSocket mux", `:148-159` `DEFAULT_WEBSOCKET_HEARTBEAT_INTERVAL_MS = 2_000`, `SRC_JSON_CODEC: TypertCodec = { mode: 'src-json' }` (`:155`).

Cost shape: **per-frame** JSON encode/decode + Chromium socket write; **per-2s** ping. `ws` and `node:http` are C++/native underneath. Framing overhead is a JSON size problem (behavioural), not a language problem. **Not a Rust win.**

### E10. asar / source loading: lazy require cache, ordinary ESM import graph

- `@deepseek-ai/dsh-lazy-require/src/index.ts:13-19` — `createRequire` cached per specifier, failures not cached (`:7-8`). Heavy native deps load on first use (sharp `@deepseek-ai/dsh-attachment-local/src/sharp.ts:6-7`, koffi `src/win32.ts:53`).
- Boot glue: `@deepseek-ai/dsh-app-boot/src/index.ts:2-6` — resolve profile, load patch layers, install Loader guards; profile resolution runs in a worker: `src/profile-resolution/worker-bootstrap.ts`.

Cost shape: **per-session-open (process start)** = Electron/Chromium start + module graph evaluation. The 6.71 s between `host.process spawn` and `process.ready` (O2) is mostly evaluating that 361 MiB asar's module graph. Rust does not fix V8 module evaluation; a **V8 code cache / snapshot** does (see ranking row 1).

### E11. Plugin load time: 66 plugins, 3.08 s observed, two 1.45 s outliers

- Measured: `logs/desktop-next.log:19` `boot.summary` — `pluginsLoaded: 66`, `observedMs: 3084`, `slowestLoadMs: 1454`; individual: `include:remote-connection (1454 ms)`, `include:authentication-token (1444 ms)`, then the preset includes at ~405-409 ms each.
- Registry shape: `:20` `entries: 240, enabled: 210, active: 210, failed: 0`. So ~3.3x more entries configured than actually loaded, and 210 actives resolved through the Loader.
- Loader mechanics: `node_modules/@deepseek-ai/cordis-plugin-loader/src/index.ts:3` (`ModuleLoader` from `./internal.ts`), intercept namespace `:26-41` (`loader/entry-init`, `loader/volatile-update`, `loader/patch-context`).

Cost shape: **per-session-open (boot)** = per-entry dynamic `import()` + plugin init, sequential-ish. `1.45 s` for `remote-connection` and `authentication-token` suggests network/credential IO inside plugin init rather than JS CPU (`to verify` from those packages' init code). Rust cannot help; pruning, parallelism and code caching can.

### E12. MCP client: HTTP/SSE generations, reconnect supervisor

- `@deepseek-ai/dsh-mcp-client/src/connection.ts:2` "Connection supervisor: owns the MCP client/transport generations for one", `:179` transport-aware grant (`resolved.transport === 'streamable-http'`), `:170` `reconnectTimer`, `:124` bounded close (`closeTimeoutMs`), timeout constants at `:23` (`MAX_TIMER_DELAY_MS`).
- Client is the official SDK: `@deepseek-ai/dsh-mcp-client/package.json` deps `@modelcontextprotocol/client`, `@modelcontextprotocol/core`, `zod`.

Cost shape: **per-tool-call** JSON-RPC round trip (network/peer-bound) + **per-generation** connection setup. Nothing CPU-bound locally. **Not a Rust win.**

### E13. Image handling: sharp — already native (not wasm)

- `@deepseek-ai/dsh-attachment-local/src/sharp.ts:1-7` "Process-realm lazy access to Sharp's CommonJS-compatible entry… Load Sharp on the first raster operation and retain its callable export" via `createLazyRequire`.
- Native binary present: `node_modules/@img/sharp-win32-x64`. Pipeline stages: `src/image.ts`, `src/normalization.ts`, `src/compression-limiter.ts`, `src/request-image.ts`.

Cost shape: **per-image** resize/encode, entirely inside libvips/sharp (C++). **Do not rewrite.**

### E14. CUA / screen capture: named-pipe IPC to a native service

- `@deepseek-ai/dsh-cua-windows/src/native-transport.ts:1` "Direct Windows pipes and WSL subprocess streams for the same native protocol", `:27-43` `connectWindowsPipe` -> `new Socket()` for `transport === 'pipe'`, else `subprocess.spawn({ stdio: { stdin: 'pipe', … stderr: { maxBytes: 65_536 } } })`.
- Service/lease plumbing: `src/native-runtime.ts`, `src/native-build.ts`, `src/windows-host.ts`; per-action telemetry `src/recent-activity.ts`.

Cost shape: **per-action** = IPC round trip + native capture/encode (image bytes dominate). **Not a Rust win**; a native service already owns the work.

### E15. Windows sandbox ACL: koffi Win32 token + **child spawn**, not PowerShell

- `@deepseek-ai/dsh-sandbox-windows-acl/src/index.ts:24` "name and exact Win32 code; a child is NEVER spawned unrestricted", `:54` `spawnSandboxed` / `spawnSandboxedInherited` / `waitForExit` from `./spawn.ts`, `:155` "One write-restricted sandbox instance: token + write-SID grants + spawn", `:358-385` `spawn(options)` -> `spawnSandboxedInherited(api, token, …)` or `spawnSandboxed(api, token, …)`.
- FFI runtime: `@deepseek-ai/dsh-sandbox-windows-acl/package.json` deps `koffi`, `@deepseek-ai/dsh-win32-process`, `yaml`.

Cost shape: **per-spawn** = CreateRestrictedToken + SID/ACE grants + CreateProcessAsUser. Already native through koffi. The only Rust-shaped idea is collapsing the FFI call count, which is microseconds against a ~100 ms Windows token+spawn. **Not a Rust win.**

### E16. PTC runtime: Node VM evaluators on the host, quickjs-wasi shipped but not the host path

- Host-side PTC service is abstract: `@deepseek-ai/dsh-ptc-runtime/src/index.ts:7-10` (Cordis service, `PtcRunRequest`/`PtcRunResult`), `:114` "Source evaluation form, independent of whether the provider retains state", `:138` registers source evaluated once per execution environment.
- The shipped provider is Node: `@deepseek-ai/dsh-ptc-runtime-node/package.json` description — "Node PTC execution with async function, REPL, scoped REPL and VM Script evaluators and optional retained state"; module preparation in `src/process.ts` (namespace/descriptor hardening around the VM context, e.g. `:214-219`).
- What I ran this session was exactly that: the dispatch pairs `tool/ptc-dispatch-start -> tool/ptc-dispatch` (154 events, 2.2 s total, avg 14 ms) are the VM call path — **14 ms average per PTC dispatch including my program's work**.
- `quickjs-wasi` ships (`node_modules/quickjs-wasi/quickjs.wasm`, `dist/`, `extensions/`) but I could not attribute an importer from source in the time budget — **`to verify`** which plugin loads it (candidates: `@earendil-works/pi-codemode`, an inspector/forge package).

Cost shape: **per-tool-call** = VM script compile + context setup + program run. Measured 14 ms average, 78 ms max, 0.1-0.3% of wall clock. A Rust runtime (e.g. an embedded JS engine sidecar) would trade context setup for IPC + serialization of every tool result — plausibly **slower** for 14 ms programs. **Not a Rust win; explicitly rank it "do not".**

### E17. Native delegation inventory (the pattern to imitate)

Already out of JS today, verified by shipped binaries in the asar tree:

| Native component | Path | Used by |
|---|---|---|
| ripgrep | `@vscode/ripgrep` + `-rg.exe` sidecar | `dsh-util-ripgrep/src/index.ts:14-21` |
| node-pty (ConPTY) | `node_modules/node-pty/build/Release` | `dsh-subprocess-local/src/terminal.ts:1,6` |
| sharp / libvips | `node_modules/@img/sharp-win32-x64` | `dsh-attachment-local/src/sharp.ts:6-7` |
| koffi FFI | `node_modules/@koromix/koffi-win32-x64` | `dsh-fs-local/src/win32.ts:48-50`, `dsh-sandbox-windows-acl` (`spawn.ts`), session jsonl `src/win32.ts:56-57` |
| sherpa-onnx (speech) | `node_modules/sherpa-onnx-node`, `sherpa-onnx-win-x64` | speech-to-text packages |
| quickjs-wasi | `node_modules/quickjs-wasi/quickjs.wasm` | **`to verify`** |
| meshcall-router | `node_modules/@agents-anywhere/dsh-bridge-next/node_modules/meshcall-router-win32-x64` | agent bridge (`ws://127.0.0.1:54281`, `logs/desktop-next.log:21`) |
| Node/Chromium zstd, http, ws, crypto | `node:zlib` etc. | E1, E9 |

Note the shape of every one of them: a **leaf capability behind an existing seam**, loaded lazily, with a JS-side adapter (`createLazyRequire`, `resolveRgPath`, `connectWindowsPipe`). None of them rewrote a service; all of them own a syscall/IPC boundary. That is the pattern any future native module should copy.

## Ranked table (impact / effort / confidence)

Ranked by *expected wall-clock saved per unit of risk*, given the 1% local ceiling (O1). "Share" = the wall-clock slice the path can influence.

| # | Hot path | Cost shape | Share it can touch | Rust wins? | Integration shape | Impact | Effort | Confidence |
|---|---|---|---|---|---|---|---|---|
| 1 | Boot / plugin load (E10, E11) | per-session-open: 7.5 s host start, 3.08 s plugin load, 2×1.45 s outliers | 100% of startup | No — V8 module eval + plugin IO, not CPU kernels | (a) keep JS: **V8 code cache / snapshot, prune 240→210 entries, parallelize include init, lazy-load `remote-connection`/`authentication-token` init** | High | Low | High (measured) |
| 2 | Session open: decode + projection replay (E2) | per-session-open, O(events) native decode + O(events) JS replay × units | 100% of open latency | Partially — the JS replay half only, and only if transcripts reach 10²–10³ MB | (c) sidecar emitting a typed projection snapshot over a pipe; not (b) | Medium (today: small), High (at scale) | High | Medium |
| 3 | Session persistence fsync (E1) | per-tool-call / per-request: open+write+fsync+close, ~14 ms observed | ~1% (in the 6.7 s total) | No — syscall-bound | (a) coalesce / batch durability barrier | Low-Med | Low | High (measured) |
| 4 | Markdown highlight (E5) | per-render, per highlighted line, shiki **JS regex engine** | renderer frame time (not measured) | Maybe — a native tokenizer beats JS regex by ~2-5x per line | (b) addon, or (a) switch to shiki's wasm oniguruma engine (no ABI risk) | Medium (TUI feel) | Medium | Low-Med (`to verify` renderer profile) |
| 5 | Session query listing (E3) | per-query: O(list) header reads + cache-miss cold opens | search latency | No — IO/zstd native; JS filter bounded | (a) SQLite index plugin already shipped | Medium at 10³+ sessions | Med | High |
| 6 | FS streaming copies (E7) | per-tool-call, O(bytes) | large-file ops only | Marginal | (b) addon — but koffi already there | Low | Med | Low |
| 7 | Token meter (E4) | per-message O(bytes) `JSON.stringify` | 0 — it is 4-chars/token arithmetic | No | (a) keep JS | None | — | High (read) |
| 8 | grep/glob (E6) | per-call subprocess | already native | No (already Rust rg) | (a) keep | None | — | High |
| 9 | PTY/spawn (E8) | per-spawn Windows create | already native | No | (a) keep | None | — | High |
| 10 | WS/HTTP framing (E9) | per-frame JSON | already C++ | No | (a) keep | None | — | High |
| 11 | MCP (E12) | per-call network | peer-bound | No | (a) keep | None | — | High |
| 12 | Image (E13) | per-image libvips | already native | No | (a) keep | None | — | High |
| 13 | CUA (E14) | per-action IPC + capture | already native service | No | (a) keep | None | — | High |
| 14 | Sandbox ACL (E15) | per-spawn token+SID via koffi | already native | No | (a) keep | None | — | High |
| 15 | PTC runtime (E16) | per-call VM script, 14 ms avg | 0.1-0.3% | **No — would likely regress** | (a) keep Node VM | None | — | Med-High |

If one row ever justifies Rust at all, it is **row 2**, and it must be shape **(c)** (sidecar over the existing exec-host-style stdio protocol, `@deepseek-ai/dsh-exec-host-ssh/src/index.ts:2-4`), not (b) — because (b) buys an Electron-version rebuild treadmill for a ~1% ceiling.

## Explicitly do NOT rewrite in Rust

Each of these fails the ROI test by evidence, not by taste:

1. **Session encode/decode** (`src/zstd.ts:111-112`, `src/index.ts:1527-1530`) — the heavy lifting is already `node:zlib` zstd in C. A Rust re-implementation adds an IPC hop to a path that measured ~14 ms per tool call (E1).
2. **Session durability mechanics** (`src/index.ts:1552-1575`, `src/win32.ts:56-57`) — fsync and Win32 publish are syscalls; the JS around them is a few hundred µs.
3. **Token meter** (`estimate.ts:13-35`) — arithmetic on `JSON.stringify` output; there is no tokenizer to accelerate.
4. **Markdown/mdast/React pipeline as a whole** (`MarkdownText.tsx:2-19`) — it is a DOM-producing React component tree; Rust is off-limits for the product's own rendering. Only the *highlighter leaf* (`highlight.ts:21-23`) is a legitimate native candidate.
5. **grep/glob** (`util-ripgrep/src/index.ts:14-21`, `glob.ts:5-6`) — ripgrep is already Rust, spawned as a subprocess. Rewriting the wrapper is pure loss.
6. **fs backend + watchers** (`fs-local/src/index.ts:11,59-69`) — chokidar + OS syscalls; koffi already bridges Win32 security descriptors (`fs-local/src/win32.ts:48-50`).
7. **PTY and shell spawn** (`subprocess-local/src/terminal.ts:1-6`) — node-pty/ConPTY is native; latency is Windows process creation.
8. **Web transport** (`host-webserver/src/index.ts:15-24`, `api-gateway/src/index.ts:148-159`) — node:http/`ws`/Chromium sockets, JSON frames. A Rust server would have to re-implement auth, upgrade routing and the Gateway descriptor binding (E9, typert note in O3).
9. **MCP client** (`mcp-client/src/connection.ts:2,170,179`) — network-bound JSON-RPC with the official SDK.
10. **Images** (`attachment-local/src/sharp.ts:6-7`) — sharp/libvips is native and current.
11. **CUA and its capture** (`cua-windows/src/native-transport.ts:1-43`) — a native service already owns capture; the JS is a pipe adapter.
12. **Windows ACL sandbox** (`sandbox-windows-acl/src/index.ts:358-385`) — koffi FFI into CreateRestrictedToken/CreateProcessAsUser; there is no JS hotspot to remove.
13. **PTC runtime** (`ptc-runtime-node` VM evaluators; measured 14 ms/dispatch, E16) — the boundary cost of an out-of-process engine would exceed the whole gain.
14. **Fuzzy name search** (`util-text-search/src/index.ts:24`) — fuzzysort is JS over small in-memory name sets.
15. **Plugin loader / Cordis service graph** (`cordis-plugin-loader/src/index.ts:3,26-41`) — it is the product's extension ABI; moving it native would fork the plugin ecosystem.

## Extension points (where a native module could attach without forking the product)

1. **`subprocess` seam** — `@deepseek-ai/dsh-subprocess-local/src/terminal.ts:1` already models PTY ownership behind an interface; a Rust PTY/supervisor (shape c) could replace the implementation without touching callers.
2. **`exec-host` transport** — `@deepseek-ai/dsh-exec-host-ssh/src/index.ts:2-4` proves a whole execution host can live in another process over stdio. This is the cheapest host for any native sidecar (fs, search, decode).
3. **`fs` seam** — `@deepseek-ai/dsh-fs-local/src/fsio.ts` (`readByteWindow`, `streamWholeText`, `localFileOperation`) are narrow leaf functions: a native implementation can be swapped behind them.
4. **`ptc-runtime` provider seam** — `@deepseek-ai/dsh-ptc-runtime/src/index.ts:114-138` treats "source evaluation form" as provider-owned; a new runtime plugin is an additive provider, not a rewrite.
5. **`sessionProjections` units** — `@deepseek-ai/dsh-session-projection/src/index.ts:315-365` registers units; a native projection engine can be added as a unit emitting checkpointed state, courtesy of `dsh-session-projection-cache`'s per-session record layout (`index.ts:3-5`).
6. **`util-ripgrep` pattern** — `src/index.ts:9-21`: "resolve the packaged executable lazily, once per process… No system executable or remote fallback" — the template for shipping any native binary (sidecar resolution, Electron unpacked path, single-file runtime fallback).
7. **`createLazyRequire`** — `@deepseek-ai/dsh-lazy-require/src/index.ts:13-19`: the sanctioned way to load a native addon without paying boot cost.

## Weaknesses (of this audit, and of the system it describes)

Audit weaknesses:

- **One session, one machine.** O1 comes from a single 10.6-minute, tool-heavy session (782 events, 64 tool calls) on a machine whose bundle is already 361 MiB of asar. A 30-minute pure-chat session would show >95% model share; a file-heavy refactor session could push local share to a few percent. `to verify` with 3-5 sessions across profiles.
- **No renderer profile.** Markdown/shiki/diff cost (E5) is unmeasured; row 4 confidence is deliberately Low-Med.
- **No per-tool-call span timing in the logs.** `logs/desktop-next.log` records startup milestones and health stalls only; `host.health :: turn.summary` (`logs/desktop-next-2026-12-14.0.jsonl`, sequence 127) carries outcome/failure only — no duration fields. The per-transition table in O1 is reconstructed from session-log `time` fields instead.
- **quickjs-wasi's importer is unattributed** (`to verify`).
- **`@napi-rs/lightningcss` absent in this bundle** (`to verify` for other builds).
- The audit read `src/` TypeScript, not `lib/` output — the shipped runtime is `lib/index.js`; transpilation does not change the shapes described, but exact line-for-line correspondence differs.

System weaknesses observed while measuring (perf-adjacent, not yet routed to a fix):

- **7 event-loop stalls in one day, worst 2671 ms** (`logs/desktop-next.log:66`), with utilization up to 0.3395 (`:99`). Something synchronous and multi-second runs on the host loop — a native rewrite of leaf paths would not touch this; finding the blocking call would. Highest-value perf work visible in the logs.
- **39 `host.tools :: execute.error-result` events** in a 3.5 h window (session-log histogram) — that is a correctness signal, not a perf one.
- **Boot spends ~11 s before the host even spawns**: icon/shortcut updates at `logs/desktop-next.log:4-8` (three `App icon` rounds between `09:26:31.5` and `09:26:33.3`), then `host.start.start` at `09:26:42.707` — a 9.4 s gap after the last icon line. That is ~50% of the 21.45 s `run.start`→`host.start.start` phase and it is Shell/COM link IO, not JS.

## What we must replicate

1. **Durability semantics, not just file writes.** Header + contiguous seq batches, one zstd *frame* per batch (so a torn tail is detectable and repairable: `src/zstd.ts:48`, `src/index.ts:1589-1598`), fsync on append, truncate-and-sync repair, temp-write + atomic publish on materialize (`:1400-1482`).
2. **Generation-based rotation with a checksum frame header** (`src/format.ts` via `index.ts:44`, `:253-263` generation filename parsing) — an append-only log with generations is what makes long-running sessions cheap to reopen.
3. **Semantic checkpoints at request/tool boundaries** (`checkpoint-policy/src/index.ts:2-4,53-58`), not per-token durability.
4. **Prefix decode with a yield budget** (`index.ts:88,1114-1134`) — never block the loop for more than ~500 ms of decode.
5. **Per-session projection records** (`session-projection-cache/src/index.ts:3-5`) so reopen replays only the suffix.
6. **Lazy native loading everywhere** (`lazy-require/src/index.ts:13-19`, `fs-local/src/win32.ts:53`, `attachment-local/src/sharp.ts:6-7`).
7. **Incremental, frontier-bounded parsing** (`markdown/incremental.ts:2-36`) and **viewport-gated highlighting** (`useViewportHighlighting.ts`).
8. **Bounded caches with explicit caps** (`session-query/src/index.ts:127-136`, `glob.ts:26`, `util-text-search/src/index.ts:200`).
9. **Reported health telemetry** (`host.health` stalls, `boot.summary`, `plugins.summary`) — the instrumentation that made this audit possible.

## Where to innovate

1. **Code-cache the boot instead of rewriting it.** The measured 6.71 s host spawn→ready (`logs/desktop-next.log:13,18`) and 3.08 s plugin load (`:19`) are V8 module-evaluation and plugin-init cost. A V8 code cache / startup snapshot for the 361 MiB asar module graph attacks the largest single local number in the product without touching the architecture. Pair it with pruning 240 registry entries to the 210 actually active.
2. **Make `remote-connection` and `authentication-token` lazy or parallel.** 1.45 s + 1.44 s of a 3.08 s plugin budget is two plugins (`:19`).
3. **Find and split the blocking call behind the stalls.** 2671 ms on a 250 ms sample window (`:66`) is a hard product-feel defect; a worker or a chunked loop beats any language choice.
4. **Native *streaming* decode + projection sidecar for very long sessions** — the only credible Rust target (row 2), delivered as an exec-host-style stdio program (`exec-host-ssh/src/index.ts:2-4`), emitting checkpoints into the existing per-session record store. Design it so the JS path stays the default and the sidecar is opt-in above a transcript-size threshold.
5. **Highlighter leaf swap** (`markdown/highlight.ts:21-23`): try shiki's wasm oniguruma engine before considering an addon — same seam, no ABI coupling, reversible behind one module.
6. **Turn real durations into telemetry.** `host.health :: turn.summary` currently carries only outcome/failure. Adding `localMs` / `modelMs` / `toolMs` fields (`logs/desktop-next-2026-12-14.0.jsonl`, sequence 127) would have replaced most of this audit's reconstruction work — and would make future ROI decisions measurable rather than shaped.
