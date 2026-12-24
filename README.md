# dsh-tools

Desktop utilities for [DeepSeek Harness](https://dsh.ai) — ten tools:
**Reload plugins & Restart DSH**, **生成 / Generate**, **优化 / Optimize**,
**↑/↓ input history**, **资源控制 / Source Control**, **常用语 / Quick phrases**,
**今日 Token 用量 / Today's token usage**, **意向回复 / Auto suggested reply**
(grey ghost text after each AI turn, Tab accepts), **切换模式 / Mode switch**
(change an existing session's agent preset between turns), and a **Tools
settings** panel.

## Install / Update

The bundle is installed straight from GitHub (no build step — the plugin is
plain ES modules, so no `prepare` script or build-script allowance is needed):

```text
plugin_manager install_bundle  target=github:NecroDriver/dsh-tools#main
```

The Plugins page then lists **dsh-tools** with the source
`github:NecroDriver/dsh-tools#main`. To pick up a new release, re-install it:

```text
plugin_manager remove_bundle   target=dsh-tools
plugin_manager install_bundle  target=github:NecroDriver/dsh-tools#main
```

With HMR enabled the new version goes live without restarting the app: a saved
`client.js` is remounted in every open window within ~0.5 s (or use 更多 →
重载插件 to force it). The plugin's `<style>` sheets are refreshed on every
remount (v0.13.4), so CSS edits apply live too — earlier versions kept the
first-injected stylesheet until the page was reloaded. Every release is tagged
(`v0.13.5`, …) — see [Releases](https://github.com/NecroDriver/dsh-tools/releases).

## What it adds

### 1. Reload plugins / Restart DSH (titlebar)

A **更多 / More** button in the Windows caption bar (the strip at the top of the
window that renders **应用** and **编辑**), with a dropdown that offers two
actions:

- **重载插件 / Reload plugins** — reloads both halves of a plugin without an app
  restart. The Host runs its `hmr` service (`reconcileProfile()`): DSH recomposes
  the profile and replaces running plugins whose backend files changed on disk.
  Then the plugin's browser bundle (`client.js`) is republished through
  `clientModules.rebuilt()` — its file is touched so the artifact revision
  changes — and every open window remounts the UI with the latest code and fresh
  plugin state. That is the desktop equivalent of F5, which the Electron shell
  does not offer. Sessions and shared terminals keep running. If the Host cannot
  hot-swap the bundle, or the swap never arrives within a few seconds, the page
  reloads itself as a fallback. (Changed bundles also swap automatically within
  ~0.5 s of saving, so the button is only needed to force a remount.)
- **重启 DSH / Restart DSH** — restarts immediately: no confirmation dialog;
  the ⚠ hint on the item warns that running tasks will be interrupted. It stops
  the DeepSeek Harness desktop app (the Electron shell and its Host process) and
  relaunches it.

The button only exists in the desktop app's title bar. In a plain browser
session (`dsh web`) nothing is rendered.

### 2. Generate draft reply (composer)

A **生成 / Generate** button in the composer's trailing controls (between the
model picker and the send button). Clicking it sends the last assistant reply
to the Host, which asks the configured model for the next message the user
would send — written **as an instruction to the AI, not as a chat message**:
intent first (`确认：/继续：/修改：…`), no greetings, thanks or other
anthropomorphic filler, the decision-relevant specifics (paths, dates,
identifiers, numbers) carried over verbatim so the draft stands on its own,
1–3 sentences in the language of the conversation. The draft fills the input
box, replacing whatever was typed. The button shows a spinner while streaming
and surfaces `[code] message` on failure. If no assistant reply exists yet it
says so and does nothing.

### 3. Optimize prompt (composer)

An **优化 / Optimize** button next to Generate. It takes the current composer
text and rewrites it into a prompt the AI understands and executes more easily
(goal, context, constraints, structured steps — intent, language, and tech
choices preserved). It also **strips anthropomorphic phrasing** — greetings,
thanks, "麻烦你了", hedges — and turns it into direct instructions; code,
paths, identifiers and numbers are kept verbatim. While Generate or Optimize
is streaming, the composer is locked (read-only) so the draft cannot race your
keystrokes; it unlocks on success or failure.

### 4. Input history (composer, ↑/↓)

Terminal-style: with the caret in the composer, **ArrowUp** loads the previous
message you sent into the input box (replacing its content), **ArrowDown**
walks back toward the newest, and cycling past the newest restores the draft
you were typing. History mode only engages when the box is empty or the caret
is at the very start of the text, so plain caret movement in multi-line drafts
keeps working; any other key hands control back to normal editing. History is
read live from the transcript (`[data-chat-flow-kind="user"]` rows, timestamps
and duplicated hidden blocks stripped), so it always matches what the session
shows.

### 5. Source Control (right "Start" toolbar)

A **资源控制** entry in the right sidebar's **开始 / Start** guide — the same
list that offers 工作区文件 / 新建终端 / 浏览网页 — opens a VSCode-style tab in
the right sidebar pane:

- Discovery mirrors **the workspace you are actually in**: the client hints
  the main-view session's `cwd` live, and that root is exclusive — no other
  workspaces' directories are scanned. (When no hint can be obtained the host
  falls back to the durable workspace registry.) Custom roots from Tools
  settings are always merged on top. Each root is checked for being a
  repository itself first; otherwise the scan descends up to three levels,
  skipping `node_modules`/build directories. Switching the main-view
  session/workspace rescans automatically, and the empty state lists the
  roots that were actually scanned.
- The **first repository group opens expanded** when the panel opens or the
  main-view workspace switches; every other group starts **collapsed** (only
  the repo name, branch and change count are shown). Click a group header to
  toggle its file list — a refresh keeps the groups as you left them.
- Changes are grouped per repository with branch name and count; each file row
  shows a status badge — **A**dded (green), **M**odified (blue), **D**eleted
  (red), **R**enamed (amber, with original path) — plus staged indication.
- Clicking a file renders its diff (tracked files: `git diff HEAD`; untracked
  files: a synthetic all-plus new-file diff). A toggle above the diff switches
  between a unified view and a side-by-side comparison; the choice is
  remembered across sessions.
- **Picture preview (v0.12.1)** — image files (`png jpg jpeg gif webp bmp ico
  svg avif`) open a preview instead of a text diff, so you can see what you
  are about to commit: a **modified** picture shows the HEAD version beside
  the working copy, a **new** one the working copy alone, a **deleted** one the
  HEAD version that would go away. Each cell carries its pixel dimensions and
  file size; clicking it opens a full-window overlay (fit ↔ actual size,
  Esc or backdrop click to close). Files over the size cap (6 MB, override with
  the `DSH_TOOLS_SC_IMAGE_MAX_BYTES` environment variable) show their size
  instead of the picture. The bytes come from the Host as base64 (`sc.image`)
  and are turned into local object URLs — nothing leaves the machine.
- Check a subset of files, then **commit** — the commit stages and commits only
  the checked paths, so unselected changes stay untouched in the working copy.
- **AI 生成 / Generate message** asks the model to draft a commit message in
  this repository's own style: the Host reads the last 20 commit subjects as a
  style reference and includes the per-file diffs of exactly the selected
  files. The draft is editable before committing.
- After committing, a **push** button appears on the group header — or skip
  the second click entirely: the commit bar's primary **提交并推送 /
  Commit & push** button commits the selection and immediately pushes, with
  the status line reading "已提交 hash · 推送中… → 已提交 hash · 已推送"
  (a push failure keeps the "committed" fact and shows the push error).
- **更新代码 / Update code** and **更新数据库 / Update database** buttons sit
  both in the panel's header row, right beside the refresh button (batched
  over every listed repository, with live progress and a summary note in a
  slim line under the header), and on each group header (that repo only):
  the former runs `git pull --rebase --autostash` (local uncommitted
  changes are stashed and restored automatically), the latter runs
  `pnpm prisma:generate` then `pnpm prisma:push`, skipping repositories that
  don't declare those scripts. All update/push entries are disabled while a
  batch or per-repo operation is in flight.
- **Process console (v0.8.1)** — per-repo updates run as interactive process
  sessions instead of fire-and-forget calls: a terminal-style console embeds
  inside the repo group, streaming the command's output live (command line
  and exit-code status in its header). While the command runs you can send
  it stdin lines (input box, Enter to send) or kill the whole process tree
  with one click. Failures get targeted one-click actions: a Prisma
  data-loss error offers "accept data loss and retry" (re-runs with
  `-- --accept-data-loss`), a rebase conflict offers "abort this update"
  (`git rebase --abort`), and the full output can always be copied.
  Batch runs walk every repo through the same sessions sequentially.

### 6. Quick phrases (composer)

A bar of **常用语 / quick phrase** pills sits inside the composer card, directly
above the input field. Clicking a pill inserts that phrase at the caret
(focuses the editor first — it never replaces the whole draft). Up to five
phrases are shown; the bar hides itself when none are configured. Phrases are
edited in Tools settings (add, edit inline, remove) and persisted on the Host.
The bar lives in the card's normal flow (it never floats over the message list
or fights DSH popups): a hidden bootstrap span registers into the overlay slot,
climbs to the composer card, and inserts a plain-DOM row right above the draft
editor; a MutationObserver re-inserts the row if a React re-render ever drops
it.

### 7. Today's token usage (sidebar foot)

A compact **今日 / today** chip at the bottom-left of the sidebar, above the
account row. It shows the day's total token usage at a glance (input + output
+ cache read + cache write, formatted `1.23M`-style) and opens a popover with
the details. The chip borrows its metrics from the other footer buttons in that
strip (36 px tall, 13 px label, 20 px icon box, hover wash, a trailing status
dot — green once the day has usage, amber after a failed fetch) so the row reads
as one family:

- today's total, plus one row per bucket — 输入 / 输出 / 缓存读 / 缓存写 —
  each with a proportional bar and its own compact value;
- a **近 7 天** mini column chart (today highlighted in the accent color);
  hovering a column instantly shows a tooltip with the date, weekday,
  that day's total and its request count (columns also carry an
  `aria-label` for assistive tech);
- a meta line with request count and active-session count, and a footer with
  the last refresh time and a manual refresh button.

Data is aggregated Host-side from durable session logs with billing-grade
semantics (replacements and retries are folded the same way the token meter
projects them; day attribution follows each event's own timestamp, so usage
splits correctly across midnight). The widget refreshes on click, when the tab
becomes visible, and every five minutes; reads are cached for 30 s and fold
incrementally per session, so an idle sidebar costs nothing. When the sidebar
is collapsed to the icon rail the chip shrinks to a 36×36 icon button.

### 8. Tools settings (Settings → Tools)

A **工具设置** section in the app settings: one switch per feature (More menu,
Generate, Optimize, Auto suggested reply, Input history, Source Control, Quick
phrases, Today's token usage, Mode switch, **Open the right sidebar on new
sessions**), a
custom model override (provider + model picked from the live `models.list`
catalog — used by Generate/Optimize/auto suggested reply/commit-message instead
of the session default), the
quick-phrases editor (up to five entries), and the Source Control scan-roots
editor (add via the native directory picker, remove individually).

The **new-session sidebar** switch (on by default) makes every *new* session open
with the right sidebar expanded (DSH itself has no such setting and ships each
new session collapsed). An existing session that DSH restores at startup keeps
its saved state (a blank session restored at startup counts as new and opens),
revisiting a session you collapsed never re-expands it, and subagent sessions
are left alone; keyboard focus stays in the composer.

### 9. Auto suggested reply (composer, grey ghost text — Tab accepts)

After **every completed AI turn** the composer shows a short **意向回复 / suggested
reply** — 1–3 sentences the model drafts as the instruction you would plausibly
send next (same AI-directed style as the Generate button: intent first, no
pleasantries, specifics carried over) — as **grey ghost text inside the empty
input**, covering the placeholder. Nothing is inserted on its own:

- press **Tab** in the composer to accept it — the text lands in the input
  (caret at the end) and you edit or send it like anything you typed;
- type anything yourself and the ghost **disappears immediately**; it does not
  come back when you clear the draft — only the next finished turn produces a
  new one;
- it also hides while a turn is running. The draft belongs to the **session**,
  not to the composer (v0.11.0): switch to another session while a turn is
  still running and come back after it finished — or let the composer remount
  (session controller rebind, plugin hot reload) right at the turn end — and
  the ghost is still there. Only sessions that were on screen **while
  running** get a draft; opening an idle session you never watched run never
  calls the model.

The draft comes from the **logged** assistant message (the Host listens to the
Session event feed for `turn/end` and drafts from the last assistant text of
that turn — never from scraped DOM), follows the **生成 / 优化 model** setting,
is cached per session for 30 minutes (re-renders and retries never re-bill the
model), and subagent sessions are skipped. The draft is kept to one short
instruction (≤30 汉字): the model is told **not to restate the previous reply**
— no re-listing its plan, paths, change points or acceptance items — only the
user's decision / next step, naming an option or value only when one must be
picked (output capped at 128 tokens). Switch it off in Tools settings with
**AI 回复结束后自动生成灰色意向回复 / Auto suggested reply**.

### 10. Shared terminals (right sidebar「共享终端」tab + popup window)

Host-owned interactive shells (real PTYs via the harness `subprocess` service) that
belong to **no Session**: start `pnpm dev`, `java -jar`, a watcher, `git pull` … once,
and every Session — past, present and future — can see the output and type into it.
Nothing is copied around by hand and the process does not die with the Session that
started it (only with the Host).

- **Person**: open the right sidebar tab「共享终端」→ **新建终端** (name optional, cwd
  defaults to the current Session's workspace; Windows shell = `pwsh.exe` when on
  PATH, else Windows PowerShell, started with `[Console]::OutputEncoding` /
  `InputEncoding` = UTF-8 so raw byte writers such as pino/sonic-boom do not come
  out as `鈥?` on a CP936 console). The console follows the live transcript; the input
  box sends a line, **Ctrl+C** interrupts, **弹出窗口** opens the same terminal in a
  separate kiosk window (`?dsh-tools-st=T1`), **关闭** kills the shell tree.
- **AI (any Session)** — global tools, registered with a short system-prompt note:
  `shared_terminal_list` · `shared_terminal_open { name?, cwd? }` ·
  `shared_terminal_send { id, input, waitMs?, until? }` (writes the line + Enter,
  returns the new output once the terminal is quiet / `until` matched — like a
  blocking shell command) · `shared_terminal_read { id, lines?, sinceLine? }` ·
  `shared_terminal_wait { id, until, waitMs?, sinceLine? }` ·
  `shared_terminal_signal { id, signal? }` · `shared_terminal_close { id }` ·
  `shared_terminal_search { id?, query, regex?, matchCase?, sinceLine?, context?,
  maxMatches? }` (v0.12.0: literal text or a regular expression over one terminal
  or **every** terminal — omit `id` — returning line/col/length plus the matching
  text and an optional `context` block of lines around each hit).
  Example: "在 T1 里跑 pnpm dev，等到出现 Local: 再告诉我地址" works from any
  Session. Every AI-typed line is preceded in the transcript by an attribution
  marker `[AI <session8>] <input>`, so the person always sees who drove the terminal.
- Reads are **line-addressed** (`from`/`toLine`, `sinceLine` cursor), transcripts are
  capped (20 000 lines / 2 MiB per terminal, newest kept), at most 8 terminals live at
  once, and the registry lives on `globalThis` so a plugin reload (titlebar ↻ or
  `dev.reconcile`) **keeps running shells** — only a Host restart ends them.
- The transcript is produced by a small line-model VT interpreter (CSI/OSC stripped,
  cursor moves / erase-line / CUP redraws applied, wide CJK = 2 cells) because
  PSReadLine repaints the input line on every keystroke with absolute `ESC[row;colH`.
  Shell env: `PAGER`/`GIT_PAGER=cat`, `LESS=FRX`, and `ELECTRON_RUN_AS_NODE` is
  removed so Electron apps started from the shell open a window instead of
  degrading to plain Node.
- Settings → Tools → **右侧栏「共享终端」页签** hides the tab only; the tools stay
  available to the AI.
- **Search (v0.12.0)**: inside a terminal **Ctrl+F** (or the search button) opens a
  find bar — plain text or `.*` regex, `Aa` for case, ↑/↓ or Enter/F3 step through
  matches, the current one highlighted in the transcript and kept in view; the
  search runs Host-side over the whole retained transcript (the note says so when
  only the newest 2000 rows were searched). The terminal list has its own search
  field: it searches every terminal at once, groups the hits per terminal with the
  matched line shown, and a click opens that terminal on the same query with the
  hit selected. Long regexes run in a worker with a watchdog (1.5 s), so a
  catastrophic pattern fails as `st-search-failed` instead of freezing the Host.
- **Built-in skill `shared-terminal`** (`skills/shared-terminal/SKILL.md`, registered as
  a runtime skill on the harness `skills` service): the tools alone did not stop
  sessions from starting private dev servers, so the skill spells out the workflow —
  `shared_terminal_list` first and reuse an existing terminal, otherwise
  `shared_terminal_open { name, cwd }`; start with `shared_terminal_send { id, input,
  until }` where `until` is a readiness marker that only appears in the output; read
  new output with `sinceLine = toLine`; Ctrl+C and restart **in the same terminal**
  when the server dies; never send secrets; tell the person the terminal name/id. It
  shows up in 技能 like every other skill, and `dev.tools` (RPC) reports
  `state` / `defineTool` / `names` / `skill` for troubleshooting.
- Tool registration needs the harness `defineTool` (it compiles the first-party
  parameter/output DSL into the strict JSON-schema subset the registry validates).
  Because this plugin lives outside the profile's `node_modules` (link: junction), it
  is imported from the harness copy by path (`DSH_INSTALL_DIR` or next to the DSH
  executable), with plain definitions as a last resort.

### 11. Mode switch (session header)

DSH locks a session's agent preset once a turn has started under it: the
header's 标准模式 / 创造模式 … label becomes read-only and the composer's
built-in picker refuses with `agent-preset/locked`, so a session that began in
标准模式 could only be switched by starting a new one. The plugin adds a
**切换模式** chip right after that label, exactly where the built-in picker is
locked (a started, non-blank session); it opens a menu listing every registered
preset with its description, marks the current one, greys out presets that
cannot be composed (with the reason on hover), and switches the session's live
Agent to the chosen preset. The new composition applies from the **next turn**
(system prompt, tools, model, skills), the header label follows, and the change
is recorded in the session log (`agent-preset/selected`) so reloads honour it.
A green pill confirms 切换成功; while a turn is running the menu says so and the
Host refuses with `turn-running`, so a switch can never cut into a running turn.
The shipped presets (标准 / 聊天 / PTC / 极简 / 创造模式) publish no name of their
own, so the chip reads their copy from the same dictionary the header label uses —
menu, pill and title always agree with the header; a preset you wrote yourself
shows its own name and description.

The chip hides where there is nothing to switch: a blank session, a session
whose picker is still unlocked (use the built-in one), a session that is not
open in this window, or when it is the only preset. Failures keep the menu open
with the Host's message and a 重试 button.

## How it works

- The Client half waits for the preload-owned caption menubar
  (`[data-windows-menu]`, an open shadow root) and appends one button that
  matches the existing 应用/编辑 styles, plus its own dropdown.
- All Host calls go through `ctx.connection.rpc.call('/api', 'dsh-tools', …)`.
  The Host route is loopback-only and same-origin; the restart path additionally
  validates that its parent process really is the DeepSeek Harness executable.
- A short-lived PowerShell wrapper (spawned hidden) starts the real helper via
  WMI `Win32_Process.Create` (`ShowWindow=0`), so it survives the process tree
  teardown: it stops the app and the Host (plus the Host's children), waits for
  all PIDs to exit, relaunches the executable, and confirms the relaunch. It
  logs to `%TEMP%\dsh-tools-restart.log`.
- Generate/Optimize register into the `conversation.input.right` slot; the
  quick-phrases bootstrap registers into `conversation.input.overlay` and
  injects a plain-DOM pill row in normal flow inside the composer card, above
  the draft editor (re-inserted by a MutationObserver if React drops it);
  Source Control registers a
  right-sidebar tab type through the `sidebarRightTabs` service (guide entry +
  tab body in `sidebar.right.pane.tab`); the settings section into
  `settings.section`.
- Today's token usage registers into `sidebar.footer.action` (the strip above
  the account row). The Host's `usage.today` RPC folds durable session logs
  through the same replacement/retry semantics the token-meter projection uses,
  keeps per-session incremental checkpoints (only new events are folded), and
  returns today's buckets, request count, a 14-day series, and the
  active-session count. The client chip is SWR: it shows stale data instantly
  and revalidates in the background.
- Source Control runs real `git` via `git -C <repo> …` (`status
  --porcelain=v1 -z`, `diff HEAD --`, `add -A -- <paths>` + `commit -m … --
  <paths>` for pathspec-scoped partial commits, `log --pretty=format:%s`,
  `push`). File paths are validated against traversal and must be current
  working-copy changes at commit time.
- LLM features use `ctx.llm.prepareCall` with the model from
  `agentDefaultModel.currentSelection()` or the Tools-settings override,
  stream the answer, and strip quotes/code fences. The composer draft is
  inserted into the Lexical composer via select-all + `insertText`.
- Auto suggested reply (v0.9.0): the Host subscribes to `session/event`, keeps
  the last assistant text of each **completed** turn per session (read backwards
  from the `turn/end` seq through `session.eventAt`, falling back to
  `snapshotEvents()`), and the `suggest.auto` RPC drafts from it with the same
  suggest pipeline as the Generate button, caching the result per session for
  30 min. The client registers a second `conversation.input.overlay` bootstrap
  (`dsh-tools-auto-suggest`), asks `suggest.auto` when the composer's
  `useSession(s => s.running)` flips true → false (never on mount), and mounts
  a `pointer-events: none` ghost div inside the composer's overlay anchor,
  aligned to the editor's first text line (recomputed when shown, so the phrase
  bar or attachments pushing the editor down never misplace it). Tab is a
  capture-phase `keydown` listener on `document`, accepted through the slot's
  `inputActions.setDraft` (fallback: select-all + `insertText`); a non-empty
  `useInput` draft dismisses the current suggestion until the next turn ends.
- Drafts outlive the composer instance (v0.11.0): the ghost component used to
  request `suggest.auto` itself when its own `useSession(s => s.running)` fell,
  and never on mount. Composer instances are short-lived — switching sessions,
  a session controller rebind or a plugin hot reload remounts the whole
  conversation tree — so over 20 days of debug logs ~73% of instances were
  replaced before their turn ended and the ghost stayed empty ("时灵时不灵").
  A factory-scope tracker (kept on `window` across client re-applies) now owns
  the request: every mounted composer feeds it the shell's global per-session
  status snapshot (`useSessionStatus`), it detects each session's running
  falling edge, requests a draft when that session was on screen while running
  (one draft per engagement), and stores the result per session for 30 min.
  The component only renders what the tracker holds (`useSyncExternalStore`)
  and reports its lifecycle; the composer's own `running` flag remains the
  fallback edge detector when the shell exposes no status snapshot.
  Diagnostics in the host debug log: `autoSuggest-mount` (session number, flag
  at mount, live instance count, gap since the previous instance of the same
  session left — a few ms means a remount, seconds or minutes a switch back),
  `autoSuggest-unmount` (instance lifetime), `autoSuggest-turn-end` (detector
  path, whether the session was watched, live composers), `autoSuggest-show`
  (how long ago the Host drafted it — small right after a turn, large when
  replayed on a later visit).
- Mode switch (v0.13.0): the chip registers into
  `conversation.session.header.actions` at order `-9` (the built-in label sits at
  `-10`) and renders only when the global session store projects the session as
  `agentPresetSelectable: false` and not blank — the same fact the header label
  uses, so the chip and the lock always agree. `mode.list` resolves the live
  Agent through the harness `agents` service, reads the composed preset
  (`agentPresets.composedPreset`), the recorded one (`presetForSession`) and the
  registry's preset rows (id, name, description, `broken`), and reports whether
  a turn is open (`turnBoundaryOf`). `mode.switch` serializes per session,
  refuses while a turn runs (`turn-running`), then calls the registry's
  `recompose(ctx, id)` — the same mount + tools/change path the built-in picker
  uses, which carries no lock — and appends the same `agent-preset/selected`
  event the built-in path records; `agent-preset/not-found` / `invalid` surface
  as `preset-not-found` / `preset-broken`. The menu and the pill portal to
  `<body>` and are placed from the chip's rect (re-measured on resize/scroll),
  Escape or an outside press closes.
- One listener per window (v0.9.1): the app's HMR can re-apply a bundle's
  client module without running the previous cleanup (a profile-graph sync
  after a reinstall, a double refresh). Two live ↑/↓ history listeners then
  fight over the same keypress — each `insertText` fires `beforeinput`, which
  resets the *other* instance's `recalled` pointer, so ↑/↓ get stuck on the
  newest entry. `registerHistoryNavigation()` and the ghost's Tab handler
  therefore publish their disposer on `window` (`__dshToolsHistoryNav`,
  `__dshToolsGhostKeyDispose`); a newer instance retires the previous one
  through that slot and its own disposer is idempotent, so a late cleanup of
  an old instance never removes the newer listener.
- Draft writes go through the composer API (v0.9.2): ↑/↓ recall and the
  Generate/Optimize buttons replace the draft with `inputActions.setDraft(text)`
  (the `InputActions` object the auto-suggest ghost receives from the
  `conversation.input.overlay` slot, published on a module-level bridge). That
  is a discrete Lexical update — the text and the editor selection stay in
  sync and the caret lands at the end. The previous `selectAll` +
  `execCommand('insertText')` write went through Lexical's `beforeinput`
  handling with a stale editor selection, which could *append* the recalled
  text to the previous one (duplicated text) and left ↑/↓ stuck;
  `execCommand` is now only the fallback when no composer slot is mounted.
- First repository opens expanded (v0.9.3): the Source Control panel's
  mount / workspace-switch effect runs `loadAll({ autoExpand: true })`, which
  replaces the `expanded` map with `{ [repos[0].id]: true }` once the scan
  returns (an empty scan leaves everything collapsed); every other group
  stays collapsed. The refresh buttons keep calling `loadAll()` without the
  flag, so a rescan keeps whatever the user opened or closed. The effect is
  guarded by a `useRef` holding the last auto-opened workspace cwd: a re-run
  with an unchanged cwd (StrictMode double-invoke, an HMR re-apply) does not
  re-open a group the user has since collapsed, while a new cwd resets the
  map and opens the first repo of the new list.
- Shared terminals (v0.10.0): `apply` captures the harness `subprocess` service
  (`ctx.inject(['subprocess'])`, absent → the tab reports `st-unavailable`) and a
  `tools` + `systemPrompt` fiber; `st.create` spawns the shell with
  `subprocess.spawnTerminal({ argv: [shell, '-NoLogo'], cwd, env, rows: 40,
  cols: 200, terminalType: 'xterm-256color', graceMs: 1500 })` and pipes the
  UTF-8 `output` stream through a StringDecoder + line-model VT interpreter into
  a per-terminal transcript (`lines`, `screenTop`, cursor). All `st.*` RPCs and
  the seven `shared_terminal_*` tools operate on the same registry
  (`globalThis.__dshToolsSharedTerminals__`), so a reload adopts running shells.
  `st.send` splices the `[AI <session8>]` marker above the cursor line, writes
  `input + '\r'`, then waits (80 ms poll) for `until`, exit or quiet
  (`idleMs` 400, budget `waitMs` ≤ 60 s, default 8 s) and returns the new text
  with `fromLine`/`toLine` so the next call can continue from `toLine`.
  Windows PowerShell resolves to the absolute `powershell.exe` path because the
  provider passes `argv[0]` straight to node-pty (no PATH lookup), and
  `ELECTRON_RUN_AS_NODE: undefined` is a tombstone that removes it from the
  child env.

## Verify / debug

- `node scripts/smoke.mjs` — Host route handler offline: envelope validation,
  loopback/same-origin rejection, dry-run restart plan, suggest/optimize
  happy paths + failure codes, settings persistence, models.list, mode.list /
  mode.switch (fake agents + agentPresets services: roster, turn-running,
  not-found, broken, same-preset no-op, serialized switches, record failure),
  dev.ping / dev.reconcile (hot-reload scheduling).
- `node scripts/test-sc.mjs` — Source Control against real temporary git
  repositories: scan/skip rules, status parsing (M/A/D/R + orig), tracked and
  synthetic diffs, partial-commit isolation, log, AI commit-message prompt
  composition, traversal guards.
- `node scripts/test-usage.mjs` — token-usage aggregation: pure fold semantics
  (replacement accounting, retry slots, cross-midnight splits, garbage
  tolerance, incremental checkpoints, day pruning) plus the route-level
  `usage.today` against a fake session-query service (growth, dead-session
  pruning, cache window, force bypass).
- `node scripts/test-client-render.cjs` — renders the client bundle in a VM
  with a mini React: guide-type registration, tab body mount, groups, badges,
  diff view, checkboxes, partial commit flow, push, quick phrases, the usage
  chip (wide + rail), its popover (buckets/chart/meta) and Escape handling,
  the auto-suggest tracker (turn end while switched away, remount at the turn
  end, mount/unmount/turn-end/show beacons), the mode-switch chip (cold-boot
  slot declaration, hidden variants, roster-driven title, menu placement and
  rows, broken preset, switch + pill, turn-running error + retry, Escape,
  list-error retry, session-not-live), disposal.
- `node scripts/test-two-stage.cjs` — the hidden two-stage restart helper
  against dummy processes (needs the Electron node binary wiring it uses).
- `node scripts/test-auto-suggest.mjs` — auto suggested reply: last-assistant
  text of a turn (`eventAt` + `snapshotEvents` fallback), aborted/subagent
  filtering, `suggest.auto` through the route (draft from the logged text,
  per-turn cache, DOM-scrape fallback, bad payload), the settings kill switch,
  teardown unsubscription.
- `node scripts/test-st.mjs` — shared terminals against a fake PTY: spawn spec
  (shell path, env tombstone, cwd fallback), the VT interpreter (CR redraws,
  erase-line, tabs, CJK, OSC titles with BEL and `ESC \`), a replay of a raw
  PSReadLine capture (CUP repaint per keystroke must not double the echo), the
  AI marker splice, line-addressed reads, send/wait (`until`, quiet, timeout),
  signals, resize, the 8-terminal cap, exit bookkeeping, close, the seven tools
  (names, plain-Node fallback, execute paths, error codes) and that teardown
  keeps shells alive.
- Host-side diagnostics go to `%TEMP%\dsh-tools-debug.log` (module load,
  dispatch results, suggest timing, restart decisions).

## Limitations

- Windows desktop app only; restart is refused (with a clear message) when the
  Host was not started by the desktop shell.
- Restart is a force stop: running tasks are interrupted, though sessions stay
  durable and reopen after relaunch.
- Generate/Optimize need the Host-side `llm` service (present in the desktop
  Web Host); without it the buttons report `llm-unavailable`.
- Generate only sees the last assistant reply, not the whole conversation.
- Mode switch needs the session to be live in this window (the Host-side
  `agents` and `agentPresets` services) and an idle turn; the new preset applies
  from the next turn, so it never changes a reply that is already being streamed.
- Token usage counts what the local session logs record — usage from other
  machines or deleted sessions is not included; the 近 7 天 series keeps the
  last 14 days only.
- Source Control reads one workspace level of git metadata: submodules are not
  recursed, and `.gitignore`d files are skipped by git itself.
- Shared terminals end with the Host process (a DSH restart kills them) and the
  transcript is plain text rebuilt from the output stream, not a screen
  recording: full-screen apps (vim, interactive installers) are hard to follow.
  `until` matches any line after the marker, including the shell's echo of the
  command — pick a string that only the program's output contains.
