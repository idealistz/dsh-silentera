# 01 · DSH plugin runtime — reverse-engineered reference

Subject: `dsh-desktop-next@2.0.27-next` (asar `F:\Tool\dsh\DSH NEXT\resources\app.asar`).
Every claim below cites the shipped TypeScript (`src/…`) where it exists; where the shipped `src/` disagrees with
the shipped `lib/` (the artifact actually executed — `package.json main`), the `lib/` line is cited and the
divergence is called out in **Weaknesses**. Paths are relative to `app.asar/node_modules/`.

## Overview

DSH is a Cordis (DI/plugin-kernel) composition driver with three layers:

1. **cordis** — the kernel: `Context` (a Proxy over a service store), `Service` (named DI provider),
   `Fiber` (one plugin activation with an epoch-driven load/unload state machine), `RegistryService`,
   `ReflectService` (provide/locate/notify), `EventsService` (5 dispatch modes). Everything a plugin
   registers is an *effect* on its fiber, so disposal is structural, not bookkeeping.
2. **cordis-plugin-loader + cordis-plugin-include** — the composition layer: a YAML/JSON entry list
   (`EntryOptions[]`) becomes `Entry` objects; each entry imports a module and starts it as a fiber under
   an entry-scoped context. `Include` is an `EntryTree` backed by a file, and overlays are patch lists
   (`{id, insert, name, config, disabled, …}`) applied to the entry list before anything mounts.
3. **dsh-app-boot** — the product boot glue: resolve a profile directory, turn
   `dsh.profile.bundles` into ordered bundle patch layers, stack the user/home/`--patch` layers on top,
   compose with `applyEntryPatches([], …)`, mount the result as the single `cordis:include` root entry,
   then audit activation against a hard-coded required-entry list.

The root `cordis.yml` of a DSH profile is literally `[]` (live profile
`C:\Users\iedalistzz\.dsh\profiles\desktop\cordis.yml:4`); the tree is *derived*, never authored in place.
Bundle = a package whose `package.json` carries `dsh.bundle.patch` pointing at one or more patch files.
It need not export any runtime code: `@deepseek-ai/dsh-base/src/index.ts:1`-`9` is `export {}` and its
entire substance is `cordis.patch.yml`.

## 1 · cordis core

### 1.1 Context
- `Context` is constructed as a Proxy: root symbol, `fiber`, `reflect`, `registry`, `events`, `logger` are
  installed in the constructor and the proxy is returned (`cordis/src/context.ts:73`-`86`).
- `Context.is()` is a global-symbol brand, not `instanceof` (`context.ts:63`-`70`).
- `extend(meta)` → prototypal child, parent untouched; `isolate(name, label)` → child whose service
  `name` resolves in a new scope; `intercept(name, config)` → child carrying extra metadata for a service
  (`context.ts:101`-`109`, `126`-`130`, `145`-`151`).
- Property read semantics live in `ReflectService.handler` (`cordis/src/reflect.ts:187`): declared
  services resolve through the store per isolation key; reading a service the fiber did not `inject`
  throws `cannot get property "X" without inject` (`reflect.ts:196`).
- Public `Context` interface: `events`, `logger`, `reflect`, `registry`, plus symbols `root`, `effect`,
  `filter`, `isolate`, `intercept` (`context.ts:16`-`33`, `44`-`52`).

### 1.2 Service — how a capability is contributed back
- `class Service<T>` constructor calls `ctx.reflect.provide(name, this, this[Service.check])`, so
  registration *is* an effect of the owning fiber and unregisters on unload (`cordis/src/service.ts:45`-`62`).
- Availability predicate: `Service.check` (`service.ts:15`-`17`), consulted by `Fiber._checkImpl`
  (`fiber.ts:625`-`637`).
- Isolation filter: a service is only visible inside its isolate label (`service.ts:64`-`66`).
- Intercept metadata: `Service.mergeIntercept` (shallow assign, `service.ts:86`-`88`) and
  `resolveIntercept` (caller's injected metadata first, then ancestor intercepts, `service.ts:99`-`112`).
- `Service.invoke` makes the service callable (e.g. `ctx.logger('x')`) via `createCallable`
  (`service.ts:53`-`55`, `cordis/src/utils.ts:236`).

### 1.3 Plugin entry shapes and `inject`
- A plugin is `Function<(ctx, config)>`, `Constructor<(ctx, config)>`, or `{ apply(ctx, config) }`
  (`cordis/src/registry.ts:92`-`133`). Static metadata: `name`, `Config` (StandardSchemaV1 validator),
  `inject`, `provide`, `intercept` (`registry.ts:100`-`111`).
- `Inject` is `string[]` or `{name: interceptConfig}` (`registry.ts:19`); `Inject.resolve` normalises it
  and walks the class prototype chain so a subclass accumulates its ancestors' deps (`registry.ts:71`-`88`).
- `@Inject(name, config)` on a class patches the static `inject`; on a method it registers an
  `ctx.inject(...)` hook that runs the method when the deps appear (`registry.ts:37`-`59`).
- `ctx.plugin(plugin, config)` creates a runtime record keyed by the resolved callback and a new
  `Fiber`; the returned fiber is also a `PromiseLike` (`registry.ts:316`-`336`).
- `ctx.inject(deps, cb)` is sugar for `ctx.plugin({inject, apply: cb})` (`registry.ts:300`-`302`).
- Fibers additionally inherit `inject` from the loader entry (`cordis-plugin-loader/src/index.ts:149`-`155`).

### 1.4 Fiber / effect / disposability
- States `PENDING, LOADING, ACTIVE, FAILED, DISPOSED, UNLOADING` (`cordis/src/fiber.ts:177`-`184`).
- The fiber's own disposer is registered as an *effect on the parent fiber*
  (`fiber.ts:292`-`325`), which is why a parent unload takes children down with it.
- Activation eligibility is an **epoch string**: `_refresh` builds `revision:implUid:implUid…` from every
  injected service's current implementation and falls back to `INACTIVE` if any is missing
  (`fiber.ts:639`-`650`); `_setEpoch` turns an epoch change into `_reload` or `_unload` (`fiber.ts:652`-`668`).
- `_reload` snapshots `committed` implementations, registers this fiber as a dependent of each foreign
  impl, then executes the plugin body (`fiber.ts:703`-`732`). `_unload` first waits until every provision
  it owns has no dependents, then runs disposers (`fiber.ts:734`-`768`).
- `fiber.effect(execute, label)` accepts a disposer, a promise of one, or an (async) iterable yielding
  disposers; disposal runs **in reverse registration order** and is single-shot
  (`fiber.ts:443`-`560`); nested effects expose a diagnostic tree via `EffectMeta` + `getEffects()`
  (`fiber.ts:126`-`131`, `596`-`600`). Creating an effect on a disposed/unloading fiber throws
  `CordisError('INACTIVE_EFFECT')` (`fiber.ts:187`-`204`, `446`-`450`).
- `await()` settles lifecycle work and rethrows the startup error (`fiber.ts:776`-`782`);
  `restart()` re-runs the plugin with the current config (`fiber.ts:790`-`796`);
  `update(config)` runs the `internal/update` waterfall and restarts, with volatile-only config
  changes applied without a remount (`fiber.ts:805`-`841`).
- `registry.delete(plugin)` disposes every fiber of that callback and drops the runtime
  (`cordis/src/registry.ts:258`-`267`).

### 1.5 ReflectService — the store itself
- `locate(ctx, name)` walks the fiber chain, preferring own `provisions`, then `committed`, then
  declared-but-inactive, and stops at a context that re-isolates the name (`reflect.ts:158`-`177`).
- `provide` mints an `Impl` (`uid, name, ctx, dependents, value, check, isolate`), rejects a second
  provision of the same name in the same isolate, registers it on the fiber's `provisions`, and its
  disposer deletes it and re-notifies (`reflect.ts:324`-`360`; `Impl` at `reflect.ts:127`-`144`).
- `set(name, value)` only works inside the providing fiber (`reflect.ts:301`-`312`).
- `notify(names)` re-checks and refreshes every fiber that declares one of the names, then emits
  `internal/service` (`reflect.ts:368`-`387`).
- `accessor(name, {get, set})` defines a computed context property (`reflect.ts:396`),
  `mixin(source, methods)` folds methods onto `ctx` — this is how `ctx.on/emit/plugin/inject/effect/`
  `provide` exist at all (`reflect.ts:266`-`269`, `415`).

### 1.6 Events (the generic hook bus)
- Dispatch modes: `emit | parallel | serial | bail | waterfall` (`cordis/src/events.ts:37`),
  implemented at `events.ts:207`, `224`, `242`, `265`, `280`, `299`.
- Listener options `prepend`, `global`, once (`events.ts:122`-`141`, `351`, `374`).
- Kernel-internal events a third party can legitimately hook:
  `internal/plugin` (fiber created, `fiber.ts:330`), `internal/status` (state transition,
  `fiber.ts:614`), `internal/config` (waterfall, config validation/interpolation,
  `cordis-plugin-loader/src/index.ts:110`-`131`), `internal/commit` (config persisted,
  `loader/index.ts:133`-`141`), `internal/update` (waterfall, `fiber.ts:828`),
  `internal/service` (`reflect.ts:385`), `internal/listener`, `internal/dispatch` (`events.ts:152`, `187`).

## 2 · The loader

### 2.1 Entry — the unit of configuration
- `EntryOptions = { id, name, config?, group?, disabled?, inject? }`
  (`cordis-plugin-loader/src/config/entry.ts:10`-`23`).
- `Entry` owns an entry-scoped `Context` (`loader.ctx.extend({[Entry.key]: this})`)
  (`entry.ts:43`-`61`; `EntryGroup.key = Symbol.for('cordis.group')` `config/group.ts:9`).
- `disabled` cascades to descendants and may be a `!!js` expression evaluated against the entry ctx
  (`entry.ts:93`-`112`, `118`-`129`).
- `update()` compares old/new options: a volatile-only config change is committed in place; anything
  else goes through `loader/partial-dispose` + a context patch + `fiber.update()` (`entry.ts:138`-`171`).
- `init()` imports the module through the owning tree and starts it with `ctx.registry.plugin(...)`,
  recording `moduleNamespace` (`entry.ts:251`-`276`). Import failures are relocated to the YAML position
  (`entry.ts:238`-`248`).
- `fiber.entry` is wired in the loader's `internal/plugin` listener, which also converts a plugin's
  self-dispose into a persisted `disabled: true` row (`loader/index.ts:149`-`195`).

### 2.2 EntryTree / EntryGroup
- `EntryTree` (`config/tree.ts:81`-`94`): `store: Dict<Entry>`, `root: EntryGroup`, `sep = ':'`,
  `resolve(id)` addressing nested ids, `create/remove/update` mutating a `commit(change)` journal,
  `import(name)` resolving `cordis:` builtins, Windows drive-letter paths as file URLs, and wrapping
  `ERR_MODULE_NOT_FOUND` into `ModuleNotFoundError` with entry source frames
  (`tree.ts:142`-`273`; abstract `commit` at `276`).
- `EntryGroup.update(list)` reconciles by id: create missing, remove vanished (`config/group.ts:86`-`104`);
  `remove()` unregisters *before* disposing so the loader can tell removal from self-dispose (`group.ts:74`-`84`).
- `Group` is the plugin form of a nested group (`group.ts:114`-`127`).
- `Loader extends EntryTree`, provides service `loader`, and `Service.check` keeps dependents pending
  while entry tasks are in flight when they inject with `await: true` (`loader/index.ts:77`-`102`, `204`-`208`).

### 2.3 Include — file-backed tree, and patch precedence
- `Include.Config = { path, initial?, patches?, enableLogs? }`
  (`cordis-plugin-include/src/index.ts:185`-`192`); it keeps a file `cache`, a write-back `journal`, an
  owner `PatchIndex`, and applies "only the latest intended tree" (`index.ts:244`-`291`).
- Patch application (`cordis-plugin-include/src/patch.ts:105`-`182`), exact rules:
  1. `{insert: EntryOptions[]}` — appended to the root list, or to the `config` of the targeted group
     `id`; the target must exist and be a group or the patch warns and is skipped (`patch.ts:140`-`151`).
  2. `{id, name?, …overrides}` — required `id`; if `name` is given it must equal the target's `name`
     or the patch is skipped with a warning; unknown `id` warns (`patch.ts:154`-`158`).
  3. **key-level last write wins** — each overridden key records the patch index that owns it
     (`patch.ts:165`-`170`), and `PatchIndex.key()` reports that owner (`patch.ts:85`-`92`).
  4. `config` is **replaced wholesale, never merged** — group children of the old config are unmounted
     (`patch.ts:161`-`163`); this is why `dsh-base` keeps mode-specific `config` out of the shared layer
     (`@deepseek-ai/dsh-base/cordis.patch.yml:6`-`10`).
  5. Patch-authored entries stay patch-owned; runtime edits route back through `routeJournal`
     (`patch.ts:189`-`273`) so a GUI edit rewrites the *patch file*, not the base file.
- `!!js` values are a first-class config primitive: the YAML tag `tag:yaml.org,2002:js` becomes
  `{__jsExpr}` (`cordis-plugin-loader/src/config/utils.ts:25`-`32`) and is evaluated with
  `new Function('ctx','expr', 'with (ctx) { return eval(expr) }')` (`utils.ts:5`-`9`), recursively,
  at config resolution time (`utils.ts:12`-`22`; wired at `loader/index.ts:124`-`131`).

### 2.4 Bundle / profile layering and precedence
- Profile manifest: `package.json` → `dsh.profile.bundles: string[]` (ordered)
  (`@deepseek-ai/dsh-package-manifest/src/types.ts:81`-`84`).
- Bundle manifest: `dsh.bundle = { patch: string | string[], platforms?, listedByDefault? }`
  (`types.ts:71`-`78`); `bundlePatchFiles`/`bundlePatchPaths` resolve one-or-many patch files
  (`dsh-app-boot/src/profile.ts:55`-`72`).
- Load order, bottom to top (`dsh-app-boot/src/profile-context.ts:75`-`85`):
  `bundle layers in dsh.profile.bundles order` → `profile cordis.patch.yml` → `$DSH_HOME/cordis.patch.yml`
  → `--patch` overlays *in argv order* → generated telemetry disable patch (last).
- Composition is literally `applyEntryPatches([], structuredClone(layers.flat()))` over an **empty** root
  (`profile.ts:857`-`864`), i.e. precedence is not special-cased anywhere else — it is just the patch
  semantics of §2.3 applied to a flat list.
- A missing bundle is skipped and reported, not fatal: `loadProfileDirectory` catches per bundle
  (resolve, `assertBundlePlatform`, compatibility) into `skippedBundles` (`profile.ts:780`-`815`).
- Installation-level keys (read from the **app's** `package.json`, i.e. `profile.installAnchor`):
  `dsh.optionalBundles` (extra names treated as optional/shipped bundles)
  `dsh-plugin-manager/lib/index.js:2513`, and `dsh.exclusiveBundles` (groups of mutually exclusive
  bundles: enabling one displaces its siblings) `lib/index.js:3589`-`3593`.
- Live desktop profile shows the shape: `dsh.profile.bundles` = `dsh-base`, `dsh-web-app`, then a chain of
  third-party bundles (`C:\Users\iedalistzz\.dsh\profiles\desktop\package.json`, `dsh.profile.bundles`),
  and `cordis.yml` = `[]`.
- The asar root manifest additionally declares `dsh.bundle.patch`, `dsh.client`, and
  `dsh.profileOnlyBundles`; i.e. the application itself is a bundle layer
  (`app.asar/package.json` → `dsh` object; consumers `dsh-plugin-manager/lib/index.js:2513`, `3589`).

## 3 · Boot: `dsh-app-boot`
`boot(binName, absoluteConfigPath, patches?, prepare?, bareModuleBaseUrl?)` (`dsh-app-boot/src/index.ts:1353`-`1420`):

1. `new Context()`; a **separate** diagnostics context borrows the logger and collects warn/error records
   so they survive root disposal (`index.ts:1363`-`1370`).
2. `ctx.baseUrl = file URL of the config directory`; `ctx.provide('dshHomePath', …)` and
   `ctx.provide('dshPath', …)` — services, so `!!js` expressions read them as `ctx` properties
   (`index.ts:1375`-`1377`).
3. `await ctx.plugin(Loader)` — the loader service exists before any config mounts (`index.ts:1378`).
4. `await prepare?.(ctx)` — host setup; stage label flips from `host preparation failed` to
   `plugin tree failed to load` after this point (`index.ts:1379`-`1380`).
5. `mountRootInclude(...)` (`index.ts:762`-`809`): registers builtins `cordis:include` (optionally a
   `HostResolvedRootInclude` that resolves bare names against `bareModuleBaseUrl`) and `cordis:group`,
   runs `prepareProfilePatches`, then creates exactly **one** root entry
   `{id: 'include', name: 'cordis:include', config: {path, patches}}` (`index.ts:793`-`803`).
6. `await ctx.get('loader')?.await()` — every entry import + fiber settles (`index.ts:1387`).
7. `auditStartupEntries(ctx, binName)` (`index.ts:1305`-`1320`): the bootstrap include and the hard-coded
   `requiredStartupEntryIds` (`agent-loop`, `tool-registry-native`, `tool-registry-ptc`, `webserver`,
   `web-runtime`, `modules`, `connection`, `headless-runner`, `acp`, `sdk-jsonrpc-server`,
   `index.ts:1046`-`1064`) must be active; missing/disabled ids are fine, other failures only warn.
8. On any throw: root dispose, then a labelled `Error`/`StartupError` carrying the composition snapshot
   and collected startup logs (`index.ts:1391`-`1416`).

Which entries exist is therefore decided by: profile `dsh.profile.bundles` → each bundle's patch files →
`cordis.patch.yml` → home patch → `--patch` overlays → patch application (insert/override/disable), and
nothing else. Row *order* carries no semantics — activation is service-availability driven
(`@deepseek-ai/dsh-base/cordis.patch.yml:12`-`13`).

Supporting boot utilities: `resolveConfigPath`/snapshot detection (`index.ts:107`-`124`), layered `.env`
loading with `DSH_*`/`XDG_*` bootstrap passthrough (`index.ts:139`-`261`), overlay parsing that rejects a
file which is not a top-level sequence and converts relative `insert.name`s to file URLs beside the patch
(`index.ts:590`-`608`, `566`-`576`), and `installFailLoud` turning `unhandledRejection`/`uncaughtException`
into one fatal exit (`index.ts:977`-`1040`).

## 4 · How tools / skills / middleware reach a session

### 4.1 `ctx.tools` (`@deepseek-ai/dsh-tools`)
- `ToolsService extends Service implements ToolRegistry` (`dsh-tools/src/index.ts:113`),
  `static inject = ['systemPrompt']` (`index.ts:114`).
- Registration seam: `register(tool: ToolDefinition): () => void` (`index.ts:168`); it inserts into the
  calling scope's layer as an effect, and when the tool carries `guidance` it also registers a system
  prompt section in the *same* effect (`index.ts:175`-`197`). Reserved name `run_code`; duplicate names in
  one scope fail (`index.ts:61`-`64`, `168`-`174`).
- Composition seams: `include(registry)` (`index.ts:224`), `restrict({allow, deny})` (`index.ts:273`),
  `setRoot(registry)` (`index.ts:435`), `setHosts(registry)` (`index.ts:512`),
  `guard(fn)` (`index.ts:583`) with `checkGuards` (`index.ts:592`). Nearer scopes shadow farther ones.
- Model-facing surface is *mounted by a root registry*, not by the service: `tool-registry-native`,
  `tool-registry-ptc` (`@deepseek-ai/dsh-base/cordis.patch.yml:545`-`550`).
- `ToolDefinition` (`dsh-tools/src/contracts.ts:57`-`128`): schema + `output` + `execute` + optional
  `finalize`/presentation/`guidance{section, order, text, retirement}` + `host` mode + `origin`.
  Restrictions `{allow?, deny?}` (`contracts.ts:502`) and `ToolGuard = (execution) => string | denial |`
  `undefined` (`contracts.ts:517`-`524`).
- The prompt side of tools is pushed by the service itself: `ctx.systemPrompt.tools(({scope,toolStep}) =>`
  `({schemas, knownNames}))` (`index.ts:145`-`153`).

### 4.2 `ctx.systemPrompt` (`@deepseek-ai/dsh-system-prompt`)
- `SystemPrompt extends Service`, `static inject = ['sessionProjections']`, config `personaPrefix/`
  `personaSuffix/toolOrder/includeHarnessIdentity/includeRuntimeContext`
  (`dsh-system-prompt/src/index.ts:492`-`501`).
- `section(PromptSection): () => void` (`index.ts:550`-`568`); `PromptSection = {name, order, text`
  `(string | (ctx) => string), interpolate?, complete?, replacement?, retirement?}`
  (`index.ts:66`-`101`). Ordered by `order` then name; `complete: true` makes it the sole section.
- `tools(provider)` (`index.ts:627`) and `variable(name, provider)` (used by agent-loop,
  `dsh-agent-loop/src/index.ts:215`-`216`).
- Assembly hook: waterfall event `system-prompt/assemble(assembly, context, next)` and
  `system-prompt/change` emit (`index.ts:26`-`49`).

### 4.3 Agent / session (`dsh-agent-loop`, `dsh-session`)
- `ctx.agents` is a **factory registry**: the loop plugin calls `ctx.agents.setFactory({createAgent,`
  `resume, createFromData})` inside an effect (`dsh-agent-loop/src/index.ts:191`-`195`, `214`);
  `AgentLoop.inject = ['agents','sessions','llm','tools','systemPrompt','sessionProjections','sessionData']`
  (`index.ts:177`), service name `agentLoop` (`index.ts:200`).
- `ctx.sessions: SessionStore` (`dsh-session/src/index.ts:36`); `Session.append(inputs)` is the only
  write path (`dsh-session/src/session.ts:131`), `seq` is the log length (`session.ts:117`).
- Session hooks: `session/created` (emit, synchronous veto allowed), `session/disposed`, `session/event`
  (post-commit emit), `session/flush` (parallel durability checkpoint)
  (`dsh-session/src/index.ts:39`-`83`). Persistence plugins are `session/flush` listeners
  (base patch row `session-persistence-jsonl`, `cordis.patch.yml:142`-`145`).
- Skills are ordinary plugins that contribute a tool plus a prompt section: rows `skill`, `skill-filesystem`,
  `tool-skill`, `upstream-skills` (`cordis.patch.yml:328`-`340`); `tool-skill` registers
  `ctx.tools.register(...)` with `guidance`, so the same two seams cover "middleware".

### 4.4 typert — the typed RPC layer
- A plugin exposes remote methods by extending `TypertRemoteService` and decorating with
  `@Remote('name')` (`dsh-host-plugin-inventory/src/index.ts:52`-`75`) — e.g.
  `pluginInventory.list()` for the GUI.
- Registration: `ctx.typert.register(contribution): TypertDisposer`, plus `get/resolve/list/`
  `getPackage/listPackages/toJSONSchema` (`dsh-typert-registry/src/service.ts:508`-`657`); the descriptor
  store supports `commit(owner, descriptors)` / `withdraw(owner, descriptors)` / `subscribe(ctx, listener)`
  (`service.ts:141`-`181`).
- Descriptors are **code-generated**, not hand-written: `InvocationDescriptor` carries `service`,
  `namespace`, `method`, per-parameter `codec`/`source: 'json'|'lookup'`, optional `scope`, `stream`,
  `cancellation`, `result` codec, `description`, `sourceLocation`
  (`dsh-typert-protocol/src/types.ts:389`-`443`); the generator lives in `@deepseek-ai/dsh-typert-loader`.
- Everything type-extensible is a declaration-merged map: `TypertLookupMap`, `TypertContextMap`,
  `TypertResourceMap`, `TypertRemoteMap`, `TypertRemoteNamespaceMap`, `TypertRemoteScopeMap`,
  `TypertRemoteEventSelection`, `PrincipalMap` (`types.ts:38`, `41`, `57`, `96`, `181`, `318`, `248`, `455`).
  This is the single most cloneable idea in the runtime: *the protocol is the TS type graph*.

## 5 · Lifecycle

| phase | mechanism | evidence |
| --- | --- | --- |
| install | pnpm in the profile dir, then bundle selection is written to `dsh.profile.bundles` (only for packages that declare `dsh.bundle` and pass platform/compat checks) | `dsh-plugin-manager/src/operations.ts:95`-`125`, `566`-`570` |
| enable/disable | a comment-preserving YAML edit of the profile's `cordis.patch.yml`: replace the last matching override, or append `{id, disabled}`; a redundant override is deleted | `dsh-plugin-manager/src/patch.ts:25`-`77` |
| load | `Entry.init()` → `tree.import(name)` → `registry.plugin(plugin, config)` | `cordis-plugin-loader/src/config/entry.ts:251`-`276` |
| start | fiber epoch becomes non-INACTIVE once every injected impl is present → `_reload` → plugin body | `cordis/src/fiber.ts:639`-`732` |
| stop | `fiber.dispose()` / `registry.delete(plugin)` → `_unload`: wait for dependents, then disposers in reverse order | `fiber.ts:292`-`325`, `734`-`768` |
| dispose | root fiber disposal cascades; `boot()` awaits it on any startup error | `dsh-app-boot/src/index.ts:1400` |
| broken entry | non-required failure → warning + FAILED fiber; required id → `StartupError`; import errors are relocated to the YAML line | `dsh-app-boot/src/index.ts:1305`-`1320`, `cordis-plugin-loader/src/config/entry.ts:238`-`248` |
| hot reload | `@deepseek-ai/dsh-hmr` watches module roots + config/manifest files; replaces module namespaces in the internal `ModuleLoader` cache, then `ctx.registry.delete(plugin)` and mounts the replacement | `dsh-hmr/src/index.ts:413`-`414`, `671`-`711`, `289` |
| config-only reload | file watch → `include.refresh()` / `entry.update()` → restart affected entries only | `dsh-hmr/src/index.ts:469`-`486`, `entry.ts:138`-`171` |
| runtime code injection | `ctx.dynamicCordisRunner` (`define`/`run`/`undefine`/`stop`): VM-evaluated agent-authored code mounted as a guarded child fiber under a `cordis-dynamic` group; a failed start is disposed before rethrow | `dsh-cordis-host-runner/src/index.ts:101`-`106`, `178`-`275`, `483`; `lifecycle.ts:22`-`45` |

## 6 · Public extension seams (with signatures)

**Kernel (cordis)**
- `ctx.plugin(plugin, config?): Fiber & PromiseLike<Fiber>` — `registry.ts:185`, `316`.
- `ctx.inject(deps: Inject, cb: (ctx, config) => any): Fiber` — `registry.ts:176`, `300`.
- `ctx.effect(execute: () => Effect, label?): Disposable<Promise<void>>` — `fiber.ts:443`-`446`.
- `ctx.on(name, listener, options?: boolean | {prepend?, global?})` / `once` — `events.ts:351`, `374`.
- `ctx.emit/parallel/serial/bail/waterfall(name, …args)` — `events.ts:242`, `224`, `265`, `280`, `299`.
- `ctx.provide(name, value?, check?: () => boolean): Disposer` — `reflect.ts:324`.
- `ctx.get(name, strict = true)` (no-inject read) — `reflect.ts:280`; `ctx.set` — `reflect.ts:301`.
- `ctx.accessor(name, {get, set})` — `reflect.ts:396`; `ctx.mixin(source, methods)` — `reflect.ts:415`.
- `ctx.extend(meta)` / `ctx.isolate(name, label?)` / `ctx.intercept(name, config)` — `context.ts:101`, `126`, `145`.
- `class Service<T>` + `Service.check`, `Service.invoke`, `Service.mergeIntercept`, `Service.resolveIntercept` — `service.ts:12`-`28`, `86`, `99`.
- `@Inject(name, config?)` decorator — `registry.ts:37`.
- Plugin statics: `name`, `Config` (StandardSchemaV1), `inject`, `provide`, `intercept` — `registry.ts:100`-`111`.
- Internal events any plugin may hook: `internal/config`, `internal/update`, `internal/plugin`, `internal/status`, `internal/service`, `internal/commit` — §1.6.

**Loader / composition**
- `ctx.loader: Loader` — `loader/index.ts:44`-`46`, `77`; `loader.create/remove/update/resolve/entries()/await/getTasks()` — `config/tree.ts:163`, `174`, `183`, `142`, `101`, `117`, `110`.
- `EntryOptions` fields above; `Entry.fiber`, `Entry.update`, `Entry.init`, `Entry.getLocation` — `entry.ts`.
- `loader/patch-context` (waterfall), `loader/partial-dispose`, `loader/entry-init`, `loader/volatile-update`, `loader/config-update` — `loader/index.ts:26`-`41`.
- `cordis:include` / `cordis:group` builtins and `PatchOptions` (`id`, `insert`, `name`, `config`, `disabled`, `inject`, `intercept`, `isolate`) — `cordis-plugin-include/src/patch.ts:5`-`16`; `ctx.loader.builtins[...]` — `loader/index.ts:87`, `app-boot/src/index.ts:769`-`787`.
- `applyEntryPatches(data, patches, warn)` — `cordis-plugin-include/src/patch.ts:105` (exported as `applyEntryPatches`, `include/src/index.ts:16`).
- `!!js` expressions in every config value — `cordis-plugin-loader/src/config/utils.ts:5`-`9`.

**Product (dsh)**
- `boot(binName, absoluteConfigPath, patches?, prepare?, bareModuleBaseUrl?)` — `dsh-app-boot/src/index.ts:1353`.
- `readBundlePatches` / `readProfilePatches` / `loadProfile` / `composeEntries` / `initProfile` — `profile-context.ts:63`, `75`; `profile.ts:830`, `857`, `227`.
- `ctx.profileContext: ProfileContext` (`name`, `dir`, `patchPath`, `startedBundles`, `overlayPaths`, `home`, …) — `profile-context.ts:15`-`36`.
- `ctx.tools.register/include/restrict/guard/setRoot/setHosts` + `ToolDefinition`, `ToolGuard`, `ToolRestriction` — §4.1.
- `ctx.systemPrompt.section/tools/variable/getSectionOrder` + `system-prompt/assemble` waterfall — §4.2.
- `ctx.agents.setFactory({createAgent, resume, createFromData})` — `agent-loop/src/index.ts:191`-`195`.
- `ctx.sessions`, `Session.append`, `session/*` events — §4.3.
- `ctx.typert.register` + `@Remote` + declaration-merged maps — §4.4.
- `ctx.hmr` (`hmr/change`, `hmr/reload` events; `watchConfig(file, refresh)`) — `dsh-hmr/src/index.ts:24`-`42`, `289`.
- `ctx.dynamicCordisRunner` (`define/run/undefine/stop/inventory/snapshot/inspectPlugin`) — `dsh-cordis-host-runner/src/index.ts:101`-`106`, `178`-`770`.
- `ctx.pluginInventory.list()` (read-only Loader projection) — `dsh-host-plugin-inventory/src/index.ts:52`-`75`.
- `writePluginEnabled(profile, id, name, enabled)` (comment-preserving enable/disable) — `dsh-plugin-manager/src/patch.ts:25`.
- `ctx.store.reconcile…`/bundle selection via `saveManifest` — `dsh-plugin-manager/src/operations.ts:91`-`125`.

## Weaknesses (found while reading)
1. **Shipped `src/` is not the shipped code.** `dsh-plugin-manager/src/index.ts` (1539 lines) contains no
   `dsh.optionalBundles` / `dsh.exclusiveBundles` handling, while `lib/index.js` (3785 lines) does at
   `:2513` and `:3589`-`:3593`. Any implementation derived from `src/` alone will silently miss the
   installation-manifest semantics. Always grep `lib/` too.
2. **Installation-manifest keys are undeclared.** `dsh-package-manifest/src/types.ts:32`-`41` declares only
   `manifestVersion`, `bundle`, `profile`, `client`; `optionalBundles`, `exclusiveBundles`, and
   `profileOnlyBundles` exist only in `app.asar/package.json` and are read by untyped
   `JSON.parse(...)` + `Array.isArray` guards (`dsh-plugin-manager/lib/index.js:2513`, `3589`).
3. **`!!js` is arbitrary code execution in configuration.** `new Function` + `with (ctx)` + `eval`
   (`cordis-plugin-loader/src/config/utils.ts:5`-`9`) means a patch file (or a downloaded bundle) can run
   anything at config-resolution time, before any plugin guard applies. No sandbox, no allowlist.
4. **Patches cannot merge `config`.** `applyPatches` replaces the key wholesale (`patch.ts:161`-`163`), so
   every later layer must restate a row's complete config — the live desktop profile does exactly that
   (`…/profiles/desktop/cordis.patch.yml:9`-`83`). Layering is coarse and hostile to partial overrides.
5. **Two writers own the same YAML.** `Loader.commit()` is explicitly a no-op (`loader/index.ts:200`-`202`),
   while `Include.commit()` and the plugin manager both rewrite patch files
   (`include/src/index.ts:360`, `dsh-plugin-manager/src/patch.ts:25`-`77`) — write-back correctness depends on
   journal/owner bookkeeping rather than a single persistence authority.
6. **`Fiber` is the hardest thing to re-implement exactly** (~842 lines, 6 states, epoch strings, `inertia`
   promise chaining, `committed` dependents, `release` handshakes; `fiber.ts:639`-`768`). A clone that
   approximates it will leak effects on cyclic service teardown or mis-handle superseded loads
   (`fiber.ts:715`-`723`).
7. **Binary-level ABI.** Plugins interoperate through Cordis-internal symbols (`symbols.effect`, `Service.tracker`,
   `Entry.key`, `EntryGroup.key`; `cordis/src/utils.ts:51`-`82`, `entry.ts:44`, `group.ts:9`). An independent
   implementation cannot run existing DSH plugins without reproducing these symbols and the proxy traps.
8. **Startup correctness is a hard-coded id list.** `requiredStartupEntryIds` (`app-boot/src/index.ts:1046`-`1064`)
   is global, not profile metadata, so any composition that renames those rows boots "successfully" while
   being unusable.
9. **No sandbox/throttle on the dynamic runner by default** — `define`/`run` accepts agent-authored host code and
   evaluates it in a VM (`dsh-cordis-host-runner/src/index.ts:178`-`186`), guarded only *after* activation
   (`lifecycle.ts:28`-`33`).

## What we must replicate
1. Proxy-Context + named service store with isolation labels, intercept metadata, and the
   "read without inject throws" contract (`reflect.ts:187`-`196`).
2. Service-as-effect: every contribution returns a disposer and dies with its fiber (`service.ts:45`-`62`).
3. Epoch-driven fiber activation: recompute eligibility from the *implementations* of injected services;
   reload/unload on change; dependent-safe teardown ordering (`fiber.ts:639`-`768`).
4. Entry tree + patch overlay model: `{id, insert, config}` with key-level last-write-wins, wholesale
   config replacement, and journal-based write-back to the owning layer (`patch.ts:105`-`273`).
5. The composition pipeline: ordered bundle patch layers → profile patch → home patch → CLI overlays, all
   flattened into one `applyEntryPatches([], …)` pass over an empty root (`profile-context.ts:75`-`85`,
   `profile.ts:857`-`864`).
6. Bundle = manifest-only package (`dsh.bundle.patch`), with `platforms`/`listedByDefault`; profile =
   `dsh.profile.bundles` order; installation = `optionalBundles`/`exclusiveBundles`/`profileOnlyBundles`
   (`types.ts:71`-`84`, `lib/index.js:2513`, `3589`).
7. Two registration seams that everything else builds on: `tools.register` and `systemPrompt.section`, both
   scope-layered and both returning the same disposer (`dsh-tools/src/index.ts:168`-`197`,
   `dsh-system-prompt/src/index.ts:550`-`568`).
8. Startup audit with a required-entry set and a non-fatal path for the rest (`app-boot/src/index.ts:1305`-`1320`).

## Where to innovate
- **Config expressionally typed, not `eval`ed.** Replace `!!js` (weakness 3) with a declared, statically typed
  expression language (or a pure JSONata/JSONPath form) so a bundle's config cannot execute arbitrary code at
  boot. That keeps `dsh-base`'s conditional rows without `new Function`.
- **Deep-merge patches with an explicit conflict report.** Add `merge: 'deep' | 'replace'` and provenance
  (`PatchIndex` already exists, `patch.ts:72`-`93`) so overlays stop restating whole configs and conflicts
  become diagnostics instead of silent last-write.
- **One persistence authority for the config file.** Fold `Include`'s journal into the `EntryTree.commit`
  contract (weakness 5) so a runtime edit and a CLI `plugin enable` cannot race.
- **Typed extension manifest.** Promote the installation keys to `DshManifest` (weakness 2) and validate them
  at boot, so `optionalBundles`/`exclusiveBundles` are schema-checked rather than duck-typed.
- **Seam-level ABI instead of symbol-level.** Publish an adapter that maps Cordis symbols onto a stable
  interface (weakness 7) so plugins can be ported.
- **Required-entry declaration per profile** rather than a hard-coded set (weakness 8): put
  `requiredEntryIds` in the bundle manifest and audit it per composition.
- **Hash-pinned dynamic code.** Sign/hash packages the `dynamicCordisRunner` mounts (weakness 9) so agent-authored
  host code is at least reproducible and auditable.

### Unverified / to verify
- The Electron `lib/main.js` never mentions `dsh-app-boot` (`lib/main.js`, 0 hits); which process calls
  `boot()` and how `--patch` reaches `ProfileContext.overlayPaths` from argv is **to verify**.
- `dsh.profileOnlyBundles` semantics (name suggests browse-only bundles) — **to verify** (only the key and the
  plugin-manager readers were proven).
- Provider-side mechanics of `@deepseek-ai/dsh-typert-loader` (descriptor generation from TS sources) were not
  read; only the descriptor/registry contract is proven here.
