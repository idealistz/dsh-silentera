# 02 - DSH Client UI Surface: How the Web Client Is Composed and What a Third-Party Plugin Can Add

Scope: official bundle in the Electron asar plus the live third-party profile. All official paths are
asar-relative (`F:/Tool/dsh/DSH NEXT/resources/app.asar/node_modules/@deepseek-ai/...`); profile paths are
`C:/Users/iedalistzz/.dsh/profiles/desktop/node_modules/@linxin666/...` abbreviated as `LINX/`.

## Overview

1. Every UI-contributing package is a DUAL-FACE npm package: the package root (`main`) is a Cordis plugin that runs in the
   host (Node), and the `./client` export subpath is a browser bundle. There is no host-side React: the host only (a) composes
   the boot graph, (b) serves the bundles, (c) injects `window.__DSH_BOOT__` into the single index.html. React components live
   exclusively in the browser half. (`dsh-client-modules/src/index.ts:1-11`)
2. The browser half is a lazy-CJS factory registered into `window.__ModuleLoader__`, consumed by the vendored Cordis Loader as
   its internal module table. (`dsh-client-modules/src/client/manifest.ts:1-36`)
3. The whole UI is ONE React tree hanging from the single `root` slot; every region, page, tab, badge and settings row is a
   slot registration. (`dsh-client-ui-renderer/src/client/app.tsx:1-22`)
4. A third-party plugin joins by inserting a Loader entry through `dsh.bundle.patch`, then registering into declared slot keys
   from its browser half. (case study below)

## 1. How client code is delivered

### 1.1 The `dsh.client` package.json key

- Recognized fields: `platform` (required string), `inject` (string[]), `external` (string[]), `immediately` (boolean).
  Validation in `dsh-client-modules/src/client/manifest.ts:238-258`; helpers at `:221-227`.
- The wire/boot row shape carries the same fields plus `config` and `isolation`: `.../manifest.ts:106-126`.
- Only `platform === 'web'` produces a client row; other platforms are ignored: `dsh-client-modules/src/index.ts:940-949`.
- The per-entry unstable switch `__unstable_enable_client_isolation` (`script` | `style` | `scriptandstyle`) is a Loader
  entry option, not a package field: `dsh-client-modules/src/index.ts:63-72`; decoding at `.../client/manifest.ts:56-96`.
- Per-package isolation is copied into the boot row (`isolation`), so the browser knows to scope that package's CSS/scripts:
  `dsh-client-modules/src/client/manifest.ts:124-125`.

### 1.2 Which file is the bundle

- The bundle is the package's own `"./client"` export; a package that declares `dsh.client` without that export is a
  composition error: `dsh-client-modules/src/index.ts:946-949` (`clientExportOf`, resolved path at `:951`).
- A real third-party manifest: `LINX/dsh-client-ui-browser-view/package.json:9-22` (exports `.` and `./client`),
  `:23-42` (`dsh.client`, `platform: "web"`, 8 official `inject` packages), `:27-29` (`dsh.bundle.patch`).
- Row identity is the exact package specifier; subpath entries and `cordis:` builtins are not client rows:
  `dsh-client-modules/src/index.ts:266-272` (`exactPackageSpecifier`), `:934-936`, `:972-975`.

### 1.3 Bundle format (verified on a real bundle)

- `LINX/dsh-client-ui-browser-view/lib/client.js:1-10` — `window.__ModuleLoader__.load({ id, factory: (require) => {...} })`,
  with `require('react')`, `require('react/jsx-runtime')`, `require('@deepseek-ai/dsh-client-ui-primitives/client')`,
  `require('@deepseek-ai/dsh-client-store')`; the module exports `apply`/`inject` at `:2391-2393` and a `meta` producer at
  `:2395-2399`.
- Module body side effects run at materialization, not at registration; factories may `require` other registered factories
  recursively: `dsh-client-modules/src/client/manifest.ts:9-30`.
- Unresolvable ids throw loudly (the runtime mirror of the build-time bundle-purity gate): `.../manifest.ts:17-22`.
- `external` names non-baseline module requests explicitly, and a row must not name its own package:
  `.../manifest.ts:119-121`, `dsh-client-modules/src/index.ts:591`. The baseline id list is `to verify`.

### 1.4 dsh-client-modules (host half) - what it composes

- Scans the host Loader's entries for packages declaring `dsh.client`, incrementally keyed by Loader entry name (fiber
  construction/disposal marks a name dirty; a microtask flush reconciles): `dsh-client-modules/src/index.ts:1-27`,
  `:931-958`.
- Serves one-or-more-plugin combo scripts plus source maps and per-package asset exports: `:468-527`
  (concatenation at `:469-473`, combo descriptor at `:502-527`), served under `/plugins/<id>/client.js` (`:291`, map at `:419`).
- Two scheduling phases `bootstrap` | `application`; every row whose isolation excludes `script` belongs to exactly one
  batch, a script-isolated row loads from its own URL: `.../client/manifest.ts:128-141`, `:163-168`, enforced at `:355-399`.
- Publishes the `clientModules` service (the web plugin table): `dsh-client-modules/src/index.ts:56-61`, `:659`.
- Browser half enrolls the kernel-built module table as `ctx.modules` and a synced-config face as `ctx.config`:
  `dsh-client-modules/src/client/index.ts:56-74`.

### 1.5 dsh-cordis-client-runner

- Browser half of dynamic dual-half packages: event subscription, closure evaluation, guard facade, and loader entries:
  `dsh-cordis-client-runner/package.json:3`; `dsh.client.inject` = renderer, api-remotes, modules, theme (`:29-39`).
- Sources: `src/client/{runtime,evaluator,guard,orchestrator,providers,slot-catalog,api-catalog,inspect-registry}.ts`
  (listing of the asar). The slot/API catalogs are the inspect surface for what a dynamically loaded plugin may call:
  `.../src/client/slot-catalog.ts`, `api-catalog.ts` (behaviour `to verify`).

### 1.6 HTML injection / boot

- `bootInjections(graph)` returns head rows in execution order: queue script, application preloads, blocking bootstrap:
  `dsh-client-modules/src/index.ts:612-651`.
- Injection rows are typed and JSON-serializable: `global`, `script`, `script-src`, `script-preload`, `style`, `html`;
  rendered into index.html after the opening head/body tag: `dsh-host-webserver/src/injections.ts:15-31`, `:96-119`.
- There is no route table here - only document injections. Anything not expressible as a row stays on `tapIndex`:
  `dsh-host-webserver/src/injections.ts:1-9`.

## 2. The slot / layout system

### 2.1 Registry ownership

- `ctx.slots` (SlotRegistry) and `ctx.uiRenderer` are provided by dsh-client-ui-renderer:
  `dsh-client-ui-renderer/src/client/index.ts:52-58`; installation at `:67-75`; `inject = ['modules']` at `:61`.
- The renderer event `slots/changed(key)` is emitted on declaration/registration changes: `.../index.ts:42-51`.
- Slot core (pure, React-free) in dsh-client-ui-slots: kinds `single | list | keyed | chain | hoc`
  (`dsh-client-ui-slots/src/client/index.ts:100-101`); scopes `root | session-maybe | session` (`:104`).
- Renderer-facing contracts (entry lookup, shadowing winners, scope adapters, locale face):
  `dsh-client-ui-slots/src/client/renderer.ts:134-276`.

### 2.2 How a plugin declares / contributes

- `register(options, component)` contributes to a DECLARED slot and may declare its own child slots, a store seat and an
  inject face. Load-time validation: registering into an undeclared slot throws; declaring an already-declared child key
  throws (one declarer per slot); keyed needs `key`, list/hoc need `id`, chain needs `select`:
  `dsh-client-ui-slots/src/client/index.ts:1187-1214`.
- Shadowing: entries in one cell coexist only at distinct priorities, ascending, lowest live entry renders; a second
  registration at an occupied priority throws: `.../index.ts:1199-1205`.
- Disposal collapses declared child slots recursively: `.../index.ts:1207-1209`.
- `slots.inject(key, callback)` = register only while the slot is declared, reconciling on declaration-epoch change;
  unload cancels the wait: `dsh-client-ui-renderer/src/client/registry.ts:218-257`, `:467`.
- Declaring is claiming: `dsh-client-ui-slots/src/client/index.ts:857`.

### 2.3 Which regions exist

- The web shell renders only `root`: `dsh-client-ui-renderer/src/client/app.tsx:1-22`.
- `root`'s occupant is the three-column AppFrame, owning sidebar | center | rightbar plus four shell seats:
  `dsh-client-ui-layout/src/client/AppFrame.tsx:1-8`, child slots `sidebar`, `main`, `rightbar`, `shell.bottom`,
  `shell.overlay`, `shell.leading` (`:39`); rendering at `:295-300` (sidebar), `:301-303`/`:62` (main), `:345` (rightbar),
  `:349` (bottom), `:352` (overlay), `:357` (leading).
- `main` is keyed by `MainPanelId`: `renderSlot('main', {}, { entryKey: panelId ?? 'conversation' })` at `AppFrame.tsx:62`.
- Sidebar holes: `sidebar.toggle.badge`, `sidebar.brand.mark`, `sidebar.brand.name`, `sidebar.panellist` (list),
  `sidebar.panellist.trailing`, `sidebar.panellist.actions`, `sidebar.workspaces`, `sidebar.settings`,
  `sidebar.footer.action`, `sidebar.session.action` (hoc):
  `dsh-client-ui-sidebar/src/client/contract/slots.ts:35-100`; panel metadata (`id: MainPanelId`, `order`, `label`) at `:131-139`.
- Settings surfaces: `settings.general.item` registrations observed in `dsh-client-ui-theme/src/client/index.ts:657`,
  `:666`; third parties use `plugins.row.config` and plugin-card seats (case study).

### 2.4 Ordering / priority

- Kinds carry per-kind options: single/keyed - `priority` shadowing rank (same key+priority throws); list - `order` plus
  `priority`; chain - `priority` ascending, lower tries first, ties keep registration order; hoc - `order` outside-in plus
  `priority`: `dsh-client-ui-slots/src/client/index.ts:801-851`, chain selector doc `:307-318`.
- List display order and shadowing rank are separate fields on a stored entry: `.../index.ts:900-902`, `:983-993`.

### 2.5 Can a plugin mount an arbitrary page or tab?

- Yes for a CENTER PAGE: register the keyed `main` slot with `key: <MainPanelId>` and a matching list row in
  `sidebar.panellist`; `ctx.layout.selectPanel(id)` then throws only if no main entry exists:
  `dsh-client-ui-layout/src/client/service.ts:31-36`, `:72-78`; `MainPanelId` is a branded string, not a closed union (`:15-16`).
- Yes for a RIGHT-PANEL TAB: `sidebar.right.pane.tab` and `.title` are keyed session-scoped seats
  (`dsh-client-ui-sidebar-right/src/client/contract/slots.ts:59-83`), fed by a tab registry whose kinds carry bands
  `builtin` / `extension` / `fallback` - an `extension` shadows a `builtin` kind:
  `dsh-client-ui-sidebar-right/src/client/tab-registry.ts:8-24`, `:97-111`, `:178-180`.
- No for a new top-level region: the frame's slot set is fixed (see 2.3); a plugin can only add slots as CHILDREN of a seat
  it itself occupies (`register` children table, `index.ts:1188-1194`).

## 3. Case study: @linxin666/dsh-web-all and one sub-plugin

### 3.1 How the aggregate reaches the profile

- Profile lists bundles, not entries: `desktop/package.json:9-22` (`@linxin666/dsh-web-all` at `:15`); the profile root
  `cordis.yml` is literally `[]` (comment: the tree is composed as patches from `dsh.profile.bundles`).
- The aggregate declares `dsh.bundle.patch`: `LINX/dsh-web-all/package.json:107-118`; its patch inserts one Loader row per
  family, namespaced `web-ui-*`, each naming the real package: `LINX/dsh-web-all/cordis.patch.yml:1-12`,
  `:28-41` (`web-ui-task-board`, `web-ui-agents`), and so on through 24 dependency packages
  (`LINX/dsh-web-all/package.json:155-179`).
- A standalone sub-plugin inserts itself the same way: `LINX/dsh-client-ui-browser-view/cordis.patch.yml:1-3`
  (`- insert: [{ id: ui-browser-view, name: @linxin666/dsh-client-ui-browser-view }]`).

### 3.2 dsh-client-ui-browser-view, end to end

1. Manifest: package name, `icon.svg` (`package.json:2,5`), `main: lib/index.js` (`:7`), `./client` bundle (`:14-17`),
   `dsh.bundle.patch` (`:27-29`), `dsh.client` (`:30-42`) - note it ships NO `src/`, only `lib/` (`:80-88`).
2. Host part (Node): CDP browser service, tool registrations, two HTTP surfaces -
   `/api/dsh-browser-view/state` (`lib/index.js:2564`) and socket `/api/dsh-browser-view/socket` (`:165`) -
   route table at `:2628`, entry-URL via the `webserver/entry-url` event at `:9580-9587`.
3. Client part: the lazy-CJS factory (`lib/client.js:1-10`).
4. Declared inject set: `['slots','locale','sidebarRightTabs','configForms','remote']` (`lib/client.js:2303-2309`) -
   Cordis waits for these services before `apply` runs.
5. i18n: `ctx.locale.register('browser-view', { zh, en })` (`:2313`), `ctx.locale.bind(NS)` (`:2323`).
6. Tab TYPE: `ctx.sidebarRightTabs.register(browserViewTabDefinition(copy))` (`:2328`); definition at `:762-777` -
   `id` = the package name, `kind: 'browser-view'`, `priority: 'extension'`, `keepMounted: true`, thunked `title`, one
   guide entry with `order: 40`.
7. Tab BODY + TITLE: `ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({ name, key: BROWSER_VIEW_TAB_ID,
   locale: NS, inject: (sessionId) => ({ sessionId, liveTitle }) }, BrowserViewPanel))` (`:2334-2348`), same for
   `.title` with `BrowserViewTabTitle` (`:2349-2363`).
8. Settings: keyed `plugins.row.config` registrations per config key (`:2364-2376`), plus a plugin-card seat installed
   through a reconciler that switches target key (`web-ui.plugin.item` vs official seat) on `slots/changed`
   (`:2260-2298`), settings card controller at `:2377-2388`.
9. Styling payload: `meta: () => ({ stylesheets: { 'packages/dsh-browser-view/src/client/panel.module.css':
   { text: () => '.mm_Yva_root{...}' } } })` (`lib/client.js:2395-2399`) - compiled CSS-module text with hashed class
   names, consuming `--dsw-alias-*` tokens.

### 3.3 Second case (center page): dsh-client-ui-task-board

- Sidebar row + center page registered together:
  `LINX/dsh-client-ui-task-board/lib/client.js:10384-10394` - `slots.inject('sidebar.panellist', ... register({ name:
  'sidebar.panellist', id: TASK_BOARD_PANEL_ID, order: PANEL_ORDER, label: () => t('entry.label') }, TaskBoardPanelIcon))`
  then `slots.inject('main', ... register({ name: 'main', key: TASK_BOARD_PANEL_ID, children: {
  'task-board.detail.section': {kind:'list',scope:'root'}, 'task-board.card.decoration': {...}, 'task-board.compose.section':
  {...} }, inject: () => ({ controller, directorySource, hasDirectoryDialog }) }, ...))` - i.e. the plugin DECLARES three new
  slots for other plugins under its own page (`:10396-10414`).
- Same shape in `dsh-agents/lib/client.js:3200-3207`, `dsh-ssh/lib/client.js:17391-17398`,
  `dsh-client-ui-skill-explorer/lib/client.js:1994-2001`.

## 4. Themes, i18n, styling isolation

- Theme service: `ctx.theme` (`dsh-client-ui-theme/src/client/index.ts:151-152`); a selectable theme is
  `{ id, colorScheme: 'light'|'dark', tokens: { name: { light, dark } } }` (`:89-97`, `:80-83`); `light`/`dark` built in
  (`:166-167`); `ctx.theme.register(definition)` returns a disposer (`:371`, token validation `:515-527`, override formatting
  at `:399`).
- Tokens are CSS custom properties, not JS: `--dsw-alias-bg-base` etc.
  (`dsh-client-ui-theme/src/styles/design-platform.css:177`, `:262`), dark block re-declaring them at `:332`, `:413-414`;
  fonts/sprites installed by `installThemeStyles`/`installIconSprite` (`index.ts:623`, `:637`).
- Third parties may bypass the registry and patch the DOM: skin-center targets `html[data-dsh-skin]` /
  `html[data-dsh-custom-theme]` (`LINX/dsh-client-ui-skin-center/lib/client.js:381`), keys off
  `body[data-ds-dark-theme]` (`:987-999`, `:1125-1126`), and contains no `ctx.theme.register` call - so the registry path
  is available but not what that plugin uses (`to verify` whether it prefers DOM injection for a reason).
- i18n: `ctx.locale.register(ns, localeOrDicts, dict?)` (`dsh-client-locale/src/client/index.ts:403-404`) and
  `ctx.locale.bind(ns)` (`:459-460`); languages are `addLanguage` rows (`:584`), dictionaries per namespace (`:586-587`).
  Slot entries carrying `locale: ns` receive a `t` bound to that namespace, re-derived on locale revision:
  `dsh-client-ui-slots/src/client/renderer.ts:9-32`.
- Styling isolation has two layers: (a) build-time CSS modules with per-bundle hashed class names
  (`layout/src/client/AppFrame.module.css` compiled; browser-view emits `.mm_Yva_root`), and (b) an OPT-IN native
  `@scope` preflight: `scopeStylesheet(doc, owner, css)` wraps a stylesheet as
  `@scope ([data-plugin="<owner>"]) to ([data-plugin]:not([data-plugin="<owner>"]))`
  (`dsh-client-ui-renderer/src/client/styles/style-scope.ts:24-51`), requires `CSSScopeRule` (`:26`), rejects top-level
  `@import`/`@namespace` (`:30-41`), and is reached only for packages whose entry isolation includes `style`
  (`dsh-client-modules/src/client/manifest.ts:59-71`, `:124-125`).
- No Tailwind/lightningcss in any shipped artifact: bundles carry already-compiled plain CSS strings
  (browser-view `lib/client.js:2396`) and the official packages ship `*.module.css` sources (e.g.
  `dsh-client-ui-layout/src/client/AppFrame.module.css`); the official build toolchain is `to verify` (devDependencies
  show tsdown/tsgo, not a CSS framework: `LINX/dsh-client-ui-browser-view/package.json:52-79`).

## 5. Limits of a third-party plugin (all proven above unless marked)

1. No new top-level region. `root` is the only ctx-level mount and AppFrame's six seats are fixed; an undeclared key throws
   `dsh-client-ui-renderer/src/client/app.tsx:19-22`, `dsh-client-ui-layout/src/client/AppFrame.tsx:39`,
   `dsh-client-ui-slots/src/client/index.ts:1192-1194`.
2. Declaring is claiming, one declarer per key - two plugins cannot both declare the same seat
   (`.../index.ts:1192-1194`, `:857`).
3. No client-side routes. The document is one index.html with typed injection rows only
   (`dsh-host-webserver/src/injections.ts:15-31`); navigation is `ctx.layout.selectPanel(MainPanelId)` over an in-memory
   store with no history/pathname/location API (`dsh-client-ui-layout/src/client/service.ts:28-54`,
   `.../client/stores.ts` exposes `selectPanel` only, `:64`, `:126`). Deep-linking to a plugin page is `to verify`.
4. No server components / no host rendering. The host contributes graph + HTTP + tools; React exists only in the browser
   factory (`dsh-client-modules/src/client/manifest.ts:9-15`; browser-view `lib/client.js:1-10`).
5. Host-side HTTP/WebSocket IS open (contrary to a naive reading): a third-party host half registers
   `/api/...` routes and sockets (`LINX/dsh-client-ui-browser-view/lib/index.js:165`, `:2564`, `:2628`).
6. A subpath Loader entry is not a client row: `dsh-client-modules/src/index.ts:934-936`, `:972-975`, `:266-272`.
7. Bundle-purity is enforced at runtime: an id outside the table throws, so an undeclared `external` dependency fails at
   materialization (`.../client/manifest.ts:17-22`, `:119-121`).
8. Stage-one (`immediately`) rows cannot be script-isolated
   (`.../client/manifest.ts:333-335`; composition error path `dsh-client-modules/src/index.ts:66-70`).
9. Third parties ship no sources: `files` = lib + patch + icon + locale
   (`LINX/dsh-client-ui-browser-view/package.json:80-88`) while `exports['./src/*']` points at nothing (`:18`) -
   debugging relies on `lib/client.js.map`.
10. Registration failures are silent by design in practice: undeclared seats throw at load time, so real plugins wrap
    every `register` in `try/catch` (`LINX/dsh-client-ui-browser-view/lib/client.js:2317-2331`, `:2345-2347`),
    hiding composition errors from the user.
11. Single window / single app instance is an Electron property of the host, not a client-slot rule: no second `root`
    occupant can exist (single-kind slot + one declarer), but the multi-window claim is `to verify`.

## 6. What we must replicate

1. One package, two faces: root `main` Cordis plugin + `./client` browser bundle + `dsh.client` + `dsh.bundle.patch`,
   entry inserted by patch so the profile's `cordis.yml` stays empty (`desktop/package.json:9-22`,
   `LINX/dsh-web-all/cordis.patch.yml:1-12`).
2. Lazy-CJS registration wrapper with `meta.stylesheets` carrying compiled CSS
   (`LINX/dsh-client-ui-browser-view/lib/client.js:1-3`, `:2395-2399`).
3. Express the UI ONLY as slot registrations, gated by `slots.inject` for declaration order
   (`dsh-client-ui-renderer/src/client/registry.ts:228-257`).
4. Components are framework-plain: composed props (`PropsRuntime`, `PropsRenderSlots`, `PropsStore`, `PropsLocale`,
   `InjectFace`), zero Cordis imports inside the component
   (`dsh-client-ui-layout/src/client/AppFrame.tsx:17-25`, `:37-42`).
5. Declare child slots inside your own registration to publish sub-surfaces
   (`LINX/dsh-client-ui-task-board/lib/client.js:10396-10411`).
6. Ship a right-panel tab as a registry type + two keyed seat registrations, not as DOM surgery
   (`LINX/dsh-client-ui-browser-view/lib/client.js:762-777`, `:2328-2363`).
7. Provide settings through existing seats (`settings.general.item`, `plugins.row.config`, plugin card seats),
   not a bespoke page (`dsh-client-ui-theme/src/client/index.ts:657-666`; browser-view `lib/client.js:2364-2388`).
8. Use `--dsw-alias-*` theme tokens and per-bundle CSS modules for styling continuity
   (`dsh-client-ui-theme/src/styles/design-platform.css:177-262`).

## 7. Where we can innovate

1. Right-panel TAB KINDS: register a kind with `priority: 'extension'` to take over a builtin kind, or `fallback` to
   sit beside it - a real hook for replacing official tabs
   (`dsh-client-ui-sidebar-right/src/client/tab-registry.ts:18-22`, `:178-180`; in use at
   `LINX/dsh-client-ui-browser-view/lib/client.js:767`).
2. First-class CENTER PAGES without touching the shell: `main` keyed registration + `sidebar.panellist` row, ordered by
   `order` (`LINX/dsh-client-ui-task-board/lib/client.js:10387-10395`; `dsh-client-ui-layout/src/client/service.ts:31-36`).
3. CHAIN slots with selectors for polymorphic routing among contributions - the only routing primitive the system has
   (`dsh-client-ui-slots/src/client/index.ts:307-318`, kind at `:101`).
4. HOC seats to wrap built-in UI (e.g. `sidebar.session.action`) without replacing it
   (`dsh-client-ui-sidebar/src/client/contract/slots.ts:235-260`, `:99`).
5. Reusable Component FACTORIES (`SlotFactoryMap` + `registerFactory`) so a widget can render under another plugin's ids
   (`dsh-client-ui-sidebar/src/client/contract/slots.ts:21-34`; `dsh-client-ui-renderer/src/client/registry.ts:211`).
6. Store seats + inject faces to carry business state across contributions without inventing a service
   (`dsh-client-ui-slots/src/client/index.ts:202-222`, `:1211-1213`).
7. `slots/changed` reconciliation to move a contribution between seats when the composition changes
   (`dsh-client-ui-renderer/src/client/index.ts:42-51`; used at `LINX/dsh-client-ui-browser-view/lib/client.js:2260-2298`).
8. Real skins through `ctx.theme.register` (tokens per scheme) instead of DOM selector patching
   (`dsh-client-ui-theme/src/client/index.ts:89-97`, `:371`).
9. Native `@scope` isolation as an opt-in for untrusted third-party CSS
   (`dsh-client-ui-renderer/src/client/styles/style-scope.ts:44-51`; switch `dsh-client-modules/src/index.ts:63-72`).

## 8. Weaknesses / open items

- Undeclared-seat throws + `try/catch` swallowing makes plugin breakage invisible (see 5.10).
- No deep-link/route for a plugin page: state-only navigation (see 5.3); verified absence of a router package in the
  shipped set (`dsh-client-ui-*` listing) and of history usage in the layout store.
- `@scope` isolation requires a modern engine and forbids `@import`/`@namespace` in plugin CSS
  (`style-scope.ts:26-41`).
- Third-party source is unavailable (lib only), so any integration must be written against `lib/types/*.d.ts` plus
  official `src/`.
- `to verify`: the baseline external module list; the official CSS build pipeline (Tailwind/lightningcss presence);
  multi-window behaviour; whether `ctx.theme.register` is reachable from a script-isolated plugin; the live wire form of
  `window.__DSH_BOOT__` (a fetch of http://127.0.0.1:54276/ returned an empty body in this sandbox); behaviour
  differences of `dsh-cordis-client-runner`'s slot catalog.
