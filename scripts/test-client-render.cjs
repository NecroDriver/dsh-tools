#!/usr/bin/env node
// Renders the dsh-tools client ScPanel against a mini hooks-capable React
// and a minimal DOM stub, then exercises the source-control flows:
// scan → diff → partial selection → AI message → commit → push → Escape.
// Run with any Node 18+:  node scripts/test-client-render.cjs
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8');

// ---------------------------------------------------------------- fake DOM
function fakeElement(tag) {
  return {
    tagName: tag,
    style: {},
    dataset: {},
    children: [],
    parentElement: null,
    listeners: {},
    className: '',
    _text: '',
    isConnected: true,
    offsetHeight: 0,
    offsetWidth: 0,
    contains(node) {
      if (node === null || node === undefined || typeof node !== 'object') return false;
      if (node === this) return true;
      return this.children.some((child) => typeof child.contains === 'function' && child.contains(node));
    },
    getBoundingClientRect() { return { top: 280, left: 8, bottom: 308, right: 56, width: 48, height: 28 }; },
    append(...nodes) {
      for (const node of nodes) if (node && typeof node === 'object') node.parentElement = this;
      this.children.push(...nodes);
    },
    appendChild(node) { this.children.push(node); node.parentElement = this; },
    insertBefore(node, ref) {
      const i = ref ? this.children.indexOf(ref) : -1;
      if (i === -1) this.children.push(node); else this.children.splice(i, 0, node);
      node.parentElement = this;
    },
    replaceChildren(...nodes) {
      for (const child of this.children) child.parentElement = null;
      this.children.length = 0;
      for (const node of nodes) { this.children.push(node); node.parentElement = this; }
    },
    remove() {
      const p = this.parentElement;
      if (p != null) { const i = p.children.indexOf(this); if (i !== -1) p.children.splice(i, 1); }
      this.parentElement = null;
    },
    setAttribute() {},
    removeAttribute() {},
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    dispatchEvent() {},
    focus() {},
    closest() { return null; },
    get firstChild() { return this.children[0] ?? null; },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v ?? ''); this.children.length = 0; },
    get innerText() { return ''; },
  };
}

const windowListeners = {};
const documentListeners = {};
const execCommands = [];
const moInstances = [];   // MutationObserver stub instances (phrase-row re-insert guard)
const sandbox = {
  console,
  setTimeout: (fn) => { queueMicrotask(fn); return 0; },
  clearTimeout() {},
  window: null,
  document: {
    getElementById: () => null,
    createElement: fakeElement,
    head: fakeElement('head'),
    body: fakeElement('body'),
    documentElement: { lang: 'zh' },
    // DOM semantics: adding the same listener (same fn) twice is a no-op; remove deletes it.
    addEventListener: (type, fn) => { const list = (documentListeners[type] ??= []); if (!list.includes(fn)) list.push(fn); },
    removeEventListener: (type, fn) => { const list = documentListeners[type]; if (list) { const at = list.indexOf(fn); if (at >= 0) list.splice(at, 1); } },
    querySelector: () => null,
    execCommand: (...args) => { execCommands.push(args); return true; },
  },
  MutationObserver: class {
    constructor(cb) { this.cb = cb; moInstances.push(this); }
    observe() { this.live = true; }
    disconnect() { this.live = false; }
    trigger() { if (this.live !== false) this.cb([]); }
  },
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
  InputEvent: class {},
  getSelection: () => null,
};
sandbox.window = {
  innerWidth: 320,
  innerHeight: 800,
  addEventListener: (type, fn) => { (windowListeners[type] ??= []).push(fn); },
  removeEventListener: () => {},
  // Same semantics as the sandbox root timer: fires on the next microtask
  // (the v0.13.0 mode-switch notice pill dismisses through window.setTimeout).
  setTimeout: (fn) => { queueMicrotask(fn); return 0; },
  clearTimeout() {},
};

// ------------------------------------------------------------- mini React
const FRAGMENT = Symbol('dsh-test-fragment');
class MiniReact {
  constructor(schedule) {
    this.schedule = schedule;
    this.instances = new Map();
    this.Fragment = FRAGMENT;
  }
  createElement(type, props, ...children) {
    const flat = [];
    const push = (child) => {
      if (child === null || child === undefined || child === false || child === true) return;
      if (Array.isArray(child)) { child.forEach(push); return; }
      flat.push(child);
    };
    children.forEach(push);
    return { type, props: props ?? {}, children: flat };
  }
  hookSlot(kind, init) {
    const inst = this.current;
    if (!inst.slots.has(inst.index)) inst.slots.set(inst.index, { kind, value: init });
    const slot = inst.slots.get(inst.index);
    inst.index += 1;
    return slot;
  }
  useState(init) {
    const slot = this.hookSlot('state', typeof init === 'function' ? init() : init);
    return [slot.value, (update) => {
      slot.value = typeof update === 'function' ? update(slot.value) : update;
      this.schedule();
    }];
  }
  useRef(init) {
    const slot = this.hookSlot('ref', { current: init });
    return slot.value;
  }
  useMemo(fn, deps) {
    const slot = this.hookSlot('memo', null);
    if (slot.value === null || !shallowEqual(slot.value.deps, deps)) slot.value = { deps, value: fn() };
    return slot.value.value;
  }
  useCallback(fn, deps) { return this.useMemo(() => fn, deps); }
  useEffect(fn, deps) {
    const slot = this.hookSlot('effect', null);
    slot.value = { fn, deps };
  }
  useSyncExternalStore(subscribe, getSnapshot) {
    const slot = this.hookSlot('store', null);
    if (slot.value === null) {
      slot.value = { snapshot: getSnapshot() };
      try { subscribe(() => { slot.value.snapshot = getSnapshot(); this.schedule(); }); } catch { /* ignore */ }
    }
    return slot.value.snapshot;
  }
}

function shallowEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

// Materialize: replace function components by their output; collect effects.
function materialize(react, element, keyPath, effects) {
  if (element === null || element === undefined || typeof element !== 'object') return element;
  if (typeof element.type === 'function') {
    const name = element.type.name || 'anon';
    const instKey = `${name}#${keyPath}`;
    let inst = react.instances.get(instKey);
    if (!inst) { inst = { index: 0, slots: new Map() }; react.instances.set(instKey, inst); }
    inst.index = 0;
    const prev = react.current;
    react.current = inst;
    let out;
    try { out = element.type(element.props); } finally { react.current = prev; }
    return materialize(react, out, keyPath, effects);
  }
  const children = element.children.map((child, i) => materialize(react, child, `${keyPath}/${i}`, effects));
  // Function refs on host nodes: hand the component a live stand-in node so
  // imperative escapes (popover anchors) can be driven from the test.
  if (typeof element.props.ref === 'function') {
    const standIn = fakeElement(String(element.type));
    element.props.ref(standIn);
  }
  return { type: element.type, props: element.props, children };
}

function findAll(node, pred, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (typeof node.type === 'string' && pred(node)) found.push(node);
  for (const child of node.children ?? []) findAll(child, pred, found);
  return found;
}
const byClass = (cls) => (node) => String(node.props.className ?? '').split(/\s+/).includes(cls);

// ------------------------------------------------------------------ run it
let pending = false;
const rerenders = [];
const schedule = () => {
  if (pending) return;
  pending = true;
  queueMicrotask(() => { pending = false; for (const fn of rerenders.splice(0)) fn(); });
};
const react = new MiniReact(schedule);

const calls = [];
let lastRunKind = 'pull';
let procPollCount = 0;
const stTerminals = [];   // v0.10.0 shared terminals the stubs serve
let stIncrementalReads = 0;
const stReadLines = ['PS D:\\proj> ', '[AI 1a2b3c4d] pnpm dev', 'ready on http://localhost:3000 (updated)', 'compiled in 120ms']; // v0.12.0 search corpus
// v0.13.0 mode switch: mutable roster the stubs serve (the Host side of
// mode.list / mode.switch is covered by scripts/smoke.mjs).
let modeRoster = { current: 'standard', running: false, presets: [
  { id: 'standard', name: '标准模式', description: '默认的均衡模式' },
  { id: 'creative', name: '创造模式', description: '更大胆的方案探索' },
] };
let modeSwitchFail = null; // set to an error object to fail the next mode.switch
const modeSwitchCalls = [];
const stubs = {
  'settings.get': () => ({ ok: true, value: { settings: {
    features: { moreMenu: true, generate: true, optimize: true, history: true, sc: true, phrases: true },
    model: { provider: '', model: '' },
    sc: { roots: [] },
    phrases: ['使用 skill 优化', '继续上面的方案'],
  } } }),
  'models.list': () => ({ ok: true, value: { providers: [], defaultSelection: null, override: null } }),
  'settings.set': (payload) => ({ ok: true, value: { settings: {
    features: { moreMenu: true, generate: true, optimize: true, history: true, sc: true, phrases: true },
    model: { provider: '', model: '' },
    sc: { roots: [] },
    phrases: Array.isArray(payload?.phrases) ? payload.phrases : [],
  } } }),
  'sc.repos': () => ({ ok: true, value: { roots: [], repos: [
    { id: 'C:/t/repo-a', name: 'repo-a', path: 'C:/t/repo-a' },
  ], truncated: false } }),
  'sc.status': () => ({ ok: true, value: { repo: 'C:/t/repo-a', branch: 'main', files: [
    { path: 'src/new.js', status: 'A', staged: false, orig: null },
    { path: 'src/mod.js', status: 'M', staged: false, orig: null },
    { path: 'src/gone.js', status: 'D', staged: true, orig: null },
  ], truncated: false } }),
  'sc.diff': () => ({ ok: true, value: { diff: 'diff --git a/f.txt b/f.txt\nindex 111..222 100644\n--- a/f.txt\n+++ b/f.txt\n@@ -1,2 +1,2 @@\n-hello\n+world\n ctx' } }),
  'sc.image': () => ({ ok: false, error: { code: 'not-image', message: 'not an image' } }), // overridden by the v0.12.1 block
  'sc.commitMessage': () => ({ ok: true, value: { draft: 'feat: add things', lang: 'zh' } }),
  'sc.commit': () => ({ ok: true, value: { commit: 'abc1234', count: 1 } }),
  'sc.push': () => ({ ok: true, value: { output: 'pushed' } }),
  'sc.pull': () => ({ ok: true, value: { repo: 'C:/t/repo-a', output: 'Already up to date.' } }),
  'sc.prisma': () => ({ ok: true, value: { repo: 'C:/t/repo-a', ran: ['prisma:generate', 'prisma:push'], output: 'done' } }),
  // v0.8.0 interactive sessions: sc.run mints sessionId; procOutput feeds
  // one "partial" chunk then completes, so the poll chain (setTimeout runs
  // as a microtask here) exercises incremental appends before resolving.
  'sc.run': (payload) => {
    lastRunKind = payload?.kind === 'prisma' ? 'prisma' : 'pull';
    return {
      ok: true,
      value: {
        sessionId: 'sess-1',
        repo: payload?.repo,
        kind: lastRunKind,
        command: lastRunKind === 'prisma'
          ? 'pnpm run prisma:generate && pnpm run prisma:push'
          : 'git pull --rebase --autostash',
      },
    };
  },
  'sc.procOutput': () => {
    procPollCount += 1;
    if (procPollCount % 2 === 1) {
      return { ok: true, value: { output: 'partial', total: 7, done: false, exitCode: null, kind: lastRunKind } };
    }
    return { ok: true, value: { output: ' + done', total: 17, done: true, exitCode: 0, kind: lastRunKind } };
  },
  'sc.procInput': () => ({ ok: true, value: {} }),
  'sc.procKill': () => ({ ok: true, value: {} }),
  'sc.rebaseAbort': () => ({ ok: true, value: { repo: 'C:/t/repo-a', output: '' } }),
  // v0.10.0 shared terminals: a two-terminal list, a transcript with one
  // AI-attributed row, and a send that only echoes the payload.
  'st.list': () => ({ ok: true, value: { max: 8, available: true, terminals: stTerminals } }),
  'st.create': (payload) => {
    const id = `T${stTerminals.length + 1}`;
    stTerminals.push({ id, name: payload?.name || id, cwd: payload?.cwd || 'C:/Users/u', state: 'running', exitCode: null, cols: 200, rows: 40, startLine: 0, endLine: 3 });
    return { ok: true, value: { terminal: stTerminals[stTerminals.length - 1] } };
  },
  'st.read': (payload) => {
    if (payload?.sinceLine !== undefined) {
      // First incremental poll: the shell rewrote line 2 in place and appended
      // line 3 (from < the previous toLine → rows from `from` are replaced).
      stIncrementalReads += 1;
      if (stIncrementalReads === 1) {
        return {
          ok: true, value: {
            terminal: { id: payload?.id, name: payload?.id, cwd: 'C:/Users/u', state: 'running', exitCode: null, cols: 200, rows: 40, startLine: 0, endLine: 4 },
            from: 1,
            toLine: 4,
            lines: ['[AI 1a2b3c4d] pnpm dev', 'ready on http://localhost:3000 (updated)', 'compiled in 120ms'],
          },
        };
      }
    }
    // The console polls forever in the browser; the sandbox runs setTimeout as
    // a microtask, so end the chain with an error (which also exercises the
    // error note) instead of starving the event loop.
    if (payload?.sinceLine !== undefined) return { ok: false, error: { code: 'st-not-found', message: 'terminal gone' } };
    return {
      ok: true, value: {
        terminal: { id: payload?.id, name: payload?.id, cwd: 'C:/Users/u', state: 'running', exitCode: null, cols: 200, rows: 40, startLine: 0, endLine: 3 },
        from: 0,
        toLine: 3,
        lines: ['PS D:\\proj> ', '[AI 1a2b3c4d] pnpm dev', 'ready on http://localhost:3000'],
        truncated: false,
      },
    };
  },
  'st.send': (payload) => ({ ok: true, value: { id: payload?.id } }),
  // v0.12.0 search: every literal occurrence in the transcript above. The
  // console search passes id; the all-terminal search passes none and gets
  // one group per terminal.
  'st.search': (payload) => {
    const scan = () => {
      const needle = payload?.matchCase ? payload.query : payload.query.toLowerCase();
      const matches = [];
      stReadLines.forEach((text, line) => {
        const hay = payload?.matchCase ? text : text.toLowerCase();
        let at = hay.indexOf(needle);
        while (at !== -1 && matches.length < (payload?.maxMatches ?? 50)) {
          matches.push({ line, col: at, length: payload.query.length, text, textCol: at });
          at = hay.indexOf(needle, at + Math.max(payload.query.length, 1));
        }
      });
      return matches;
    };
    const matches = scan();
    // Same shape for both: the Host always returns one group per terminal asked.
    const results = stTerminals
      .filter((term) => payload?.id === undefined || term.id === payload.id)
      .map((term) => ({ id: term.id, name: term.name, state: term.state, matches, total: matches.length, truncated: false, from: 0, toLine: stReadLines.length }));
    return { ok: true, value: { results } };
    },
  'usage.today': () => ({ ok: true, value: {
    timeZone: 'Asia/Shanghai',
    today: { day: '2026-11-23', isToday: true, inputTokens: 180_000, outputTokens: 42_000, cacheReadTokens: 980_000, cacheWriteTokens: 32_500, requests: 17, total: 1_234_500 },
    days: Array.from({ length: 14 }, (_, i) => ({ day: `2026-11-${String(10 + i)}`, isToday: i === 13, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, requests: 0, total: i === 13 ? 1_234_500 : i === 12 ? 40_000 : 0 })),
    activeSessions: 4,
  } }),
  // v0.9.0 auto suggested reply: the Host drafts from the logged assistant
  // message; the client only passes sessionId/lang (+ DOM fallback text).
  'suggest.auto': (payload) => ({ ok: true, value: { draft: '好的，我先看一下这个分支规则。', lang: payload?.lang ?? 'zh', seq: 5 } }),
  'mode.list': () => ({ ok: true, value: modeRoster }),
  'mode.switch': (payload) => {
    modeSwitchCalls.push(payload);
    if (modeSwitchFail !== null) { const err = modeSwitchFail; modeSwitchFail = null; return { ok: false, error: err }; }
    const from = modeRoster.current;
    const changed = from !== payload?.agentPreset;
    modeRoster = { ...modeRoster, current: payload?.agentPreset };
    return { ok: true, value: { changed, from, to: payload?.agentPreset } };
  },
};
const call = async (method, payload) => {
  calls.push({ method, payload });
  await new Promise((resolve) => setImmediate(resolve));
  return (stubs[method] ?? (() => ({ ok: false, error: { code: 'unknown', message: method, details: {} } })))(payload);
};

const registrations = [];
const slotSetups = []; // ctx.slots.inject(name, setup) — setup is the effect body (re-run on slot re-declaration)
const fibers = [];       // ctx.inject(names, cb) captures
const fakeTabs = {       // sidebarRightTabs registry stub
  defs: [],
  disposed: [],
  register(def) { this.defs.push(def); const h = { def }; this.disposed.push(h); return () => { h.gone = true; }; },
};
let registerOverride = null; // race simulation: throws for a duplicate live entry id
// Cold page load emulation: shell slots are declared before dsh-tools' apply()
// runs, but the conversation composer slots are declared ~1s later (the shell
// loads first). ctx.slots.register() on an undeclared slot throws exactly like
// the renderer; ctx.slots.inject() defers the setup until declareSlots().
const declaredSlots = new Set();
const pendingSetups = [];
const isDeclared = (name) => declaredSlots.has(name) || (typeof name === 'string' && !name.startsWith('conversation.'));
const declareSlots = (...names) => {
  names.forEach((n) => declaredSlots.add(n));
  for (const p of pendingSetups.filter((x) => isDeclared(x.name))) {
    pendingSetups.splice(pendingSetups.indexOf(p), 1);
    p.setup();
  }
};
const ctx = {
  get: () => undefined,
  connection: { rpc: { call: (channel, key, envelope) => call(envelope.method, envelope.payload) } },
  inject: (names, cb) => {
    const fiber = { dispose() { this.disposed = true; } };
    fibers.push({ names, cb, fiber });
    return fiber;
  },
  slots: {
    register: (reg, render) => {
      if (registerOverride) registerOverride(reg);
      if (!isDeclared(reg.name)) throw new Error(`slot "${reg.name}" is not declared (a parent entry's children table must declare it)`);
      const entry = { slot: reg.name, ...reg, render, unregistered: false };
      registrations.push(entry);
      return () => { entry.unregistered = true; };
    },
    inject: (name, setup) => {
      slotSetups.push({ name, setup });
      if (!isDeclared(name)) {
        const pending = { name, setup };
        pendingSetups.push(pending);
        return () => { const at = pendingSetups.indexOf(pending); if (at >= 0) pendingSetups.splice(at, 1); };
      }
      return setup();
    },
  },
};

const captured = [];
sandbox.window.__ModuleLoader__ = { load: (definition) => { captured.push(definition); } };
vm.createContext(sandbox);
vm.runInContext(SOURCE, sandbox, { filename: 'client.js' });
if (captured.length !== 1) { console.error('FAIL loader captured', captured.length); process.exit(1); }
const mod = captured[0].factory((name) => {
  if (name === 'react') return react;
  throw new Error(`unexpected require: ${name}`);
});

const check = (label, condition) => {
  if (!condition) { console.error(`FAIL: ${label}`); process.exitCode = 1; }
  else console.log(`ok - ${label}`);
};

const dispose = mod.apply(ctx);

// Cold page load: apply() ran BEFORE the shell declared the composer slots.
// Nothing composer-related may be registered yet, and nothing may have thrown
// (a direct ctx.slots.register() on an undeclared slot would have failed
// silently in the console — the v0.9.0 "no ghost after restart" bug).
check('cold boot: composer slots not yet declared', !isDeclared('conversation.input.overlay'));
check('cold boot: ghost not registered before the declaration', registrations.find((r) => r.id === 'dsh-tools-auto-suggest') === undefined);
check('cold boot: ghost setup is waiting for the declaration', pendingSetups.some((p) => p.name === 'conversation.input.overlay' && /autoSuggest-inject/.test(String(p.setup))));
check('cold boot: phrase bar setup is waiting too', pendingSetups.some((p) => p.name === 'conversation.input.overlay' && /dsh-tools-phrases/.test(String(p.setup))));
check('cold boot: mode chip not registered before the header slot is declared', registrations.find((r) => r.id === 'dsh-tools-mode-switch') === undefined);
check('cold boot: mode chip setup is waiting for the header declaration', pendingSetups.some((p) => p.name === 'conversation.session.header.actions' && /dsh-tools-mode-switch/.test(String(p.setup))));
check('cold boot: no Tab listener before the declaration', !(documentListeners.keydown ?? []).some((fn) => /autoSuggest|Tab/.test(String(fn))));
declareSlots('conversation.input.overlay', 'conversation.input.right', 'conversation.session.header.actions');
check('declaration: ghost registered', registrations.find((r) => r.id === 'dsh-tools-auto-suggest') !== undefined);
check('declaration: phrase bar registered', registrations.find((r) => r.id === 'dsh-tools-phrases') !== undefined);
check('declaration: composer buttons registered', registrations.some((r) => r.slot === 'conversation.input.right'));
const modeReg = registrations.find((r) => r.id === 'dsh-tools-mode-switch');
check('declaration: mode chip registered right after the built-in header label',
  modeReg?.slot === 'conversation.session.header.actions' && modeReg.order === -9 && modeReg.label() === '切换模式');
check('declaration: pending setups drained', pendingSetups.length === 0);

// 0) guide type registration via the sidebarRightTabs capture
const tabsFiber = fibers.find((f) => f.names.includes('sidebarRightTabs'));
check('sidebarRightTabs fiber requested', tabsFiber !== undefined);
tabsFiber.cb({ sidebarRightTabs: fakeTabs });
const sessionsFiber = fibers.find((f) => f.names.includes('sessions'));
check('sessions fiber requested for root hints', sessionsFiber !== undefined);
// Stable snapshot object — the real store caches; a fresh object per call
// would look like an ever-changing snapshot to useSyncExternalStore. `let` +
// subscribe stub so the v0.9.3 workspace-switch test can swap the cwd and
// push the change through the store like the real sessions service does.
let fakeSessionsSnapshot = {
  byId: {
    s1: { id: 's1', cwd: 'D:/Workspace/personal/reader', retainedBy: { mainView: 2 } },
    s2: { id: 's2', cwd: 'D:/Workspace/personal', retainedBy: {} },
  },
};
let sessionsChanged = () => {};
sessionsFiber.cb({ sessions: { list: {
  getSnapshot: () => fakeSessionsSnapshot,
  subscribe: (onChange) => { sessionsChanged = onChange; return () => {}; },
} } });
check('tab type registered once', fakeTabs.defs.length === 1);
const def = fakeTabs.defs[0];
check('type id/kind', def?.id === 'dsh-tools-sc' && def?.kind === 'dsh-tools-sc');
check('guide entry shape', def?.guide?.[0]?.id === 'sc' && def.guide[0].order === 5
  && typeof def.guide[0].title === 'function' && typeof def.guide[0].description === 'function'
  && typeof def.guide[0].icon === 'function');

const paneTab = registrations.find((r) => r.slot === 'sidebar.right.pane.tab' && r.key === 'dsh-tools-sc');
check('pane tab body registered', paneTab !== undefined);
const usageReg = registrations.find((r) => r.slot === 'sidebar.footer.action');
check('usage chip registered in sidebar footer', usageReg?.id === 'dsh-tools-usage'
  && usageReg.order === 5 && typeof usageReg.render === 'function'
  && typeof usageReg.label === 'function' && usageReg.label() === '今日 Token 用量');
check('no shell overlay drawer', registrations.find((r) => r.slot === 'shell.overlay') === undefined);

const settle = () => new Promise((resolve) => setImmediate(resolve));
// Effects run async work that writes hook state; materialize again after.
// paneTab.render is the component itself, so wrap it in an element to give
// materialize a function-type node (it installs the hooks context).
const render = () => materialize(react, react.createElement(paneTab.render, {}), '', []);
const runEffects = async () => {
  const fns = [];
  for (const inst of react.instances.values()) {
    for (const slot of inst.slots.values()) if (slot.kind === 'effect' && slot.value?.fn) fns.push(slot.value.fn);
  }
  for (const fn of fns) { try { fn(); } catch { /* effect error surfaces on settle */ } }
  await settle(); await settle();
};

(async () => {
  // 1) tab body mounts and loads repositories immediately
  let tree = render(); await runEffects(); tree = render();
  const step = async () => { tree = render(); await runEffects(); tree = render(); };
  check('tab body rendered', findAll(tree, byClass('dsh-tools-scTab'))[0] !== undefined);
  const reposCall = calls.find((c) => c.method === 'sc.repos');
  check('sc.repos hints only the main-view session cwd (m03593)',
    JSON.stringify(reposCall?.payload?.roots) === JSON.stringify(['D:/Workspace/personal/reader']),
    `roots=${JSON.stringify(reposCall?.payload?.roots)}`);
  check('repo group shown', findAll(tree, byClass('dsh-tools-scRepoName'))[0]?.children[0] === 'repo-a');
  check('branch chip', findAll(tree, byClass('dsh-tools-scBranch'))[0]?.children[0] === 'main');
  // Opening the panel expands the FIRST repository (v0.9.3, user request
  // 2026-12-02): the chevron is open and its file rows are listed right away.
  const openChevs = (node) => findAll(node, (n) => byClass('dsh-tools-scChev')(n) && String(n.props.className).includes('is-open'));
  check('first repo group expanded by default',
    openChevs(tree).length === 1
    && findAll(tree, byClass('dsh-tools-scFiles')).length === 1
    && findAll(tree, byClass('dsh-tools-scFile')).length === 3);
  check('group head aria-expanded is true',
    findAll(tree, byClass('dsh-tools-scGroupHeadMain'))[0]?.props['aria-expanded'] === true);
  // Clicking the head collapses it — and the effect re-fire this harness does
  // on every step() must NOT re-open it (auto-open is once per workspace).
  findAll(tree, byClass('dsh-tools-scGroupHeadMain'))[0].props.onClick();
  await settle();
  await step();
  check('clicking the group head collapses it', findAll(tree, byClass('dsh-tools-scFiles')).length === 0);
  findAll(tree, byClass('dsh-tools-scGroupHeadMain'))[0].props.onClick();
  await settle();
  await step();
  check('clicking again expands it', findAll(tree, byClass('dsh-tools-scFiles')).length === 1);
  const files = findAll(tree, byClass('dsh-tools-scFile'));
  check('three file rows', files.length === 3);
  const badges = findAll(tree, byClass('dsh-tools-scBadge')).map((b) => b.children[0]).sort().join(',');
  check('badges A,D,M', badges === 'A,D,M');

  // 2) diff toggles
  const mains = findAll(tree, byClass('dsh-tools-scFileMain'));
  mains[0].props.onClick();
  await settle();
  await step();
  const diff = findAll(tree, byClass('dsh-tools-scDiff'))[0];
  check('diff rendered', diff !== undefined && diff.children.some((line) => line.children[0] === '+world'));
  check('unified view filters git preamble (v0.7.10)',
    diff !== undefined && diff.children.every((line) => line.children[0] !== 'diff --git a/f.txt b/f.txt'
      && line.children[0] !== '--- a/f.txt' && line.children[0] !== '+++ b/f.txt'));

  // 2b) diff layout toggle (v0.7.9): unified default → split → back.
  const styleBtn = () => findAll(tree, byClass('dsh-tools-scMini'))
    .find((b) => b.children.some((c) => c.children?.[0] === '纵向' || c.children?.[0] === '横向'));
  check('diff style toggle present (unified)', styleBtn() !== undefined
    && styleBtn().props['aria-pressed'] === 'false');
  check('split view absent before toggle', findAll(tree, byClass('dsh-tools-scDiffSplit')).length === 0);
  styleBtn().props.onClick();
  await settle(); await step();
  const split = findAll(tree, byClass('dsh-tools-scDiffSplit'))[0];
  check('split view rendered', split !== undefined);
  check('split view filters git preamble (v0.7.10)',
    split !== undefined && split.children.every((cell) => cell.children?.[0] !== 'diff --git a/f.txt b/f.txt'
      && cell.children?.[0] !== '--- a/f.txt'));
  check('split hunk header kept', findAll(tree, byClass('dsh-tools-dh'))[0]?.children[0] === '@@ -1,2 +1,2 @@');
  const splitCells = findAll(tree, byClass('dsh-tools-dc'));
  const delCell = splitCells.find((c) => String(c.props.className).includes('is-del'));
  const addCell = splitCells.find((c) => String(c.props.className).includes('is-add'));
  check('split pairs del/add rows', delCell?.children[0] === 'hello' && addCell?.children[0] === 'world');
  const nos = findAll(tree, byClass('dsh-tools-dno')).map((n) => n.children[0]).join(',');
  check('split line numbers follow hunk header', nos === '1,1,2,2', `nos=${nos}`);
  check('toggle pressed in split mode', styleBtn()?.props['aria-pressed'] === 'true');
  styleBtn().props.onClick();
  await settle(); await step();
  check('back to unified', findAll(tree, byClass('dsh-tools-scDiffSplit')).length === 0
    && findAll(tree, byClass('dsh-tools-scDiff')).length === 1);

  // 2c) v0.12.1 picture preview (用户需求 2026-12-18：图片格式需要支持预览).
  //     Image files open a before/after preview instead of a text diff:
  //     new → working copy only, deleted → HEAD only, modified → both;
  //     over the size cap → note without data; Host failure → error note.
  const statusStub = stubs['sc.status'];
  const pngSide = (w, h, data) => ({ size: 64, data, width: w, height: h });
  stubs['sc.status'] = () => ({ ok: true, value: { repo: 'C:/t/repo-a', branch: 'main', files: [
    { path: 'src/new.png', status: 'A', staged: false, orig: null },
    { path: 'src/mod.png', status: 'M', staged: false, orig: null },
    { path: 'src/gone.png', status: 'D', staged: true, orig: null },
    { path: 'src/huge.png', status: 'M', staged: false, orig: null },
    { path: 'src/broken.png', status: 'M', staged: false, orig: null },
  ], truncated: false } });
  stubs['sc.image'] = (payload) => {
    const value = {
      'src/new.png': { mime: 'image/png', head: null, current: pngSide(16, 9, 'TmV3') },
      'src/mod.png': { mime: 'image/png', head: pngSide(40, 30, 'SGVhZA=='), current: pngSide(80, 60, 'Q3Vycg==') },
      'src/gone.png': { mime: 'image/png', head: pngSide(4, 4, 'R29uZQ=='), current: null },
      'src/huge.png': { mime: 'image/png', head: { tooLarge: true, size: 9437184 }, current: { tooLarge: true, size: 10485760 } },
    }[payload.file];
    return value
      ? { ok: true, value: { repo: payload.repo, file: payload.file, ...value } }
      : { ok: false, error: { code: 'not-image', message: 'not an image' } };
  };
  const refresh = async () => {
    findAll(tree, byClass('dsh-tools-scIconBtn')).find((b) => b.props.title === '刷新').props.onClick();
    await settle(); await settle(); await settle();
    tree = render();
  };
  const openFile = async (path) => {
    findAll(tree, byClass('dsh-tools-scFileMain')).find((b) => b.props.title === path).props.onClick();
    await settle(); await step();
  };
  const imageNodes = () => findAll(tree, (n) => n.type === 'img' && byClass('dsh-tools-scImage')(n));
  const imageLabels = () => findAll(tree, byClass('dsh-tools-scImageLabel'))
    .map((l) => l.children.map((c) => c.children[0]).join('|')).join(';');
  const diffCallsFor = (path) => calls.filter((c) => c.method === 'sc.diff' && c.payload.file === path).length;
  await refresh();
  check('image fixture listed (5 files)', findAll(tree, byClass('dsh-tools-scFile')).length === 5);
  await openFile('src/mod.png');
  check('modified image → HEAD + current previews, both data URLs',
    imageNodes().length === 2 && imageNodes().every((img) => String(img.props.src).startsWith('data:image/png;base64,')),
    JSON.stringify(imageNodes().map((img) => img.props.src)));
  check('labels carry dimensions · size',
    imageLabels() === '改动前（HEAD）|40 × 30 · 64 B;改动后（当前）|80 × 60 · 64 B', imageLabels());
  check('no text diff for an image file',
    findAll(tree, byClass('dsh-tools-scDiff')).length === 0 && findAll(tree, byClass('dsh-tools-scDiffBar')).length === 0
    && diffCallsFor('src/mod.png') === 0);
  const modCall = calls.filter((c) => c.method === 'sc.image' && c.payload.file === 'src/mod.png').pop();
  check('sc.image payload for a modified image',
    modCall?.payload?.repo === 'C:/t/repo-a' && modCall?.payload?.file === 'src/mod.png'
    && modCall?.payload?.untracked === false && modCall?.payload?.deleted === false && modCall?.payload?.orig === null,
    JSON.stringify(modCall?.payload));
  findAll(tree, byClass('dsh-tools-scImageBtn'))[0].props.onClick();
  await settle(); await step();
  check('clicking a preview opens the zoom overlay',
    findAll(tree, byClass('dsh-tools-scZoom')).length === 1 && findAll(tree, byClass('dsh-tools-scZoomImg')).length === 1
    && String(findAll(tree, byClass('dsh-tools-scZoomImg'))[0].props.src).startsWith('data:image/png;base64,SGVhZA=='));
  const zoomBar = findAll(tree, byClass('dsh-tools-scZoomBar'))[0];
  const zoomButtons = () => findAll(zoomBar, byClass('dsh-tools-scMini')).map((b) => b.children[0]);
  check('zoom bar offers actual-size + close', zoomButtons().join(',') === '实际大小,关闭', zoomButtons().join(','));
  const closeBtn = () => findAll(findAll(tree, byClass('dsh-tools-scZoomBar'))[0], byClass('dsh-tools-scMini'))
    .find((b) => b.children[0] === '关闭');
  closeBtn().props.onClick();
  await settle(); await step();
  check('close leaves the zoom overlay', findAll(tree, byClass('dsh-tools-scZoom')).length === 0);
  await openFile('src/new.png');
  check('new image → working copy only, labelled 新文件',
    imageNodes().length === 1 && imageLabels() === '新文件|16 × 9 · 64 B', imageLabels());
  check('new image payload sets untracked', calls.filter((c) => c.method === 'sc.image').pop()?.payload?.untracked === true);
  await openFile('src/gone.png');
  check('deleted image → HEAD only, labelled 将删除的文件（HEAD）',
    imageNodes().length === 1 && imageLabels() === '将删除的文件（HEAD）|4 × 4 · 64 B', imageLabels());
  check('deleted image payload sets deleted', calls.filter((c) => c.method === 'sc.image').pop()?.payload?.deleted === true);
  await openFile('src/huge.png');
  check('over the size cap → note per side, no <img>',
    imageNodes().length === 0 && findAll(tree, byClass('dsh-tools-scImageNote')).length === 2
    && findAll(tree, byClass('dsh-tools-scImageNote')).every((n) => n.children[0] === '图片太大，无法预览'));
  await openFile('src/broken.png');
  check('Host failure → error note',
    imageNodes().length === 0 && findAll(tree, byClass('dsh-tools-scNote')).some((n) => String(n.props.className).includes('is-error')));
  stubs['sc.status'] = statusStub;
  await refresh();
  check('fixture restored (3 files)', findAll(tree, byClass('dsh-tools-scFile')).length === 3);

  // 3) partial selection → commit bar
  const boxes = findAll(tree, (n) => n.type === 'input' && n.props.type === 'checkbox');
  check('three checkboxes', boxes.length === 3);
  boxes[1].props.onChange();
  await settle();
  await step();
  check('commit bar appears', findAll(tree, byClass('dsh-tools-scCommitBar')).length === 1);
  check('selection count', findAll(tree, byClass('dsh-tools-scCount'))[0]?.children[0] === '3');

  // 4) AI message
  const genBtn = findAll(tree, byClass('dsh-tools-scBtn')).find((b) => b.children.some((c) => c.children?.[0] === 'AI 生成'));
  check('generate button present', genBtn !== undefined);
  genBtn.props.onClick();
  await settle(); await settle();
  await step();
  const msgBox = findAll(tree, byClass('dsh-tools-scMsg'))[0];
  check('message filled', msgBox?.props.value === 'feat: add things');
  const msgCall = calls.find((c) => c.method === 'sc.commitMessage');
  check('commitMessage got selection', JSON.stringify(msgCall?.payload.files) === JSON.stringify(['src/mod.js']));

  // 5) commit with the AI message
  // v0.8.3: 提交并推送 took over is-primary; v0.8.4 gave plain 提交 an icon
  // too, so locate it by its span text child like the other buttons.
  const commitBtn = findAll(tree, byClass('dsh-tools-scBtn'))
    .find((b) => b.children.some((c) => c.children?.[0] === '提交'));
  check('commit button present', commitBtn !== undefined);
  commitBtn.props.onClick();
  await settle(); await settle();
  await step();
  const commitCall = calls.find((c) => c.method === 'sc.commit');
  check('commit sent only selected file', JSON.stringify(commitCall?.payload.files) === JSON.stringify(['src/mod.js']));
  check('commit message forwarded', commitCall?.payload.message === 'feat: add things');
  check('committed note shows hash', findAll(tree, (n) => n.children[0] === '已提交 abc1234').length === 1);

  // 5b) v0.8.3 提交并推送 — one click fires sc.commit then sc.push
  const reboxes = findAll(tree, (n) => n.type === 'input' && n.props.type === 'checkbox');
  reboxes[0].props.onChange();
  await settle();
  await step();
  const combinedBtn = findAll(tree, byClass('dsh-tools-scBtn'))
    .find((b) => b.children.some((c) => c.children?.[0] === '提交并推送'));
  check('commit-and-push button present as primary', combinedBtn !== undefined
    && String(combinedBtn.props.className).includes('is-primary'));
  const beforeCombined = calls.length;
  combinedBtn.props.onClick();
  await settle(); await settle(); await settle();
  await step();
  const combinedCommit = calls.slice(beforeCombined).find((c) => c.method === 'sc.commit');
  const combinedPush = calls.slice(beforeCombined).find((c) => c.method === 'sc.push');
  check('commit-and-push: one click fires commit then push',
    combinedCommit !== undefined && combinedPush !== undefined
    && calls.indexOf(combinedCommit) < calls.indexOf(combinedPush));
  check('commit-and-push final note', findAll(tree, (n) => n.children[0] === '已提交 abc1234 · 已推送').length === 1);

  // 6) push from the group header
  const pushBtn = findAll(tree, byClass('dsh-tools-scIconBtn')).find((b) => b.props.title === '推送');
  check('push button present', pushBtn !== undefined);
  pushBtn.props.onClick();
  await settle(); await settle();
  check('push called', calls.some((c) => c.method === 'sc.push'));

  // 6b) v0.7.5 per-group update buttons: 更新代码 / 更新数据库 icons
  //     (v0.8.0: both now drive interactive sc.run sessions + a console)
  const pullBtn = findAll(tree, byClass('dsh-tools-scIconBtn'))
    .find((b) => b.props.title === '更新代码：git pull --rebase --autostash');
  check('group update-code button present', pullBtn !== undefined);
  pullBtn.props.onClick();
  await settle(); await settle(); await settle();
  // Sample BEFORE runEffects()/step(): this harness re-fires the mount
  // effect, whose loadAll() intentionally resets the console sessions
  // (a rescan resets the panel in production too).
  tree = render();
  check('sc.run called with repo path + kind pull (v0.8.0)',
    calls.some((c) => c.method === 'sc.run' && c.payload?.repo === 'C:/t/repo-a' && c.payload?.kind === 'pull'));
  check('console block rendered (v0.8.0)', findAll(tree, byClass('dsh-tools-scConsole')).length === 1);
  const consoleOut = findAll(tree, byClass('dsh-tools-scConsoleOut'))[0];
  check('console streams incremental chunks', String(consoleOut?.children[0] ?? '').includes('partial')
    && String(consoleOut?.children[0] ?? '').includes(' + done'));
  check('console state shows exit 0', findAll(tree, byClass('dsh-tools-scConsoleState'))[0]?.children[0] === '退出码 0');
  check('console copy action present',
    findAll(tree, byClass('dsh-tools-scMini')).some((b) => b.children.some((c) => c?.children?.[0] === '复制输出')));
  await step();
  check('pull success note', findAll(tree, (n) => n.children[0] === '代码已更新').length === 1);
  const dbBtn = findAll(tree, byClass('dsh-tools-scIconBtn'))
    .find((b) => b.props.title === '更新数据库：pnpm prisma:generate → pnpm prisma:push');
  check('group update-database button present', dbBtn !== undefined);
  dbBtn.props.onClick();
  await settle(); await settle(); await settle();
  check('sc.run called with repo path + kind prisma (v0.8.0)',
    calls.some((c) => c.method === 'sc.run' && c.payload?.repo === 'C:/t/repo-a' && c.payload?.kind === 'prisma'));

  // 6c) v0.7.5 top update bar: both buttons sweep every listed repository
  const barButtons = findAll(tree, byClass('dsh-tools-scMini'));
  const topPull = barButtons.find((b) => b.children.some((c) => c?.children?.[0] === '更新代码'));
  const topDb = barButtons.find((b) => b.children.some((c) => c?.children?.[0] === '更新数据库'));
  check('top update bar shows both buttons', topPull !== undefined && topDb !== undefined);
  const pullsBefore = calls.filter((c) => c.method === 'sc.run').length;
  topPull.props.onClick();
  await settle(); await settle(); await settle();
  // Sample BEFORE runEffects(): this fake harness re-fires every effect on
  // each step(), which re-runs loadAll() and its intentional batchNote
  // reset — real React only re-runs that effect on a workspace switch.
  tree = render();
  check('batch pull swept the repo', calls.filter((c) => c.method === 'sc.run').length === pullsBefore + 1);
  check('batch summary note', findAll(tree, byClass('dsh-tools-scBatchNote'))[0]?.children[0] === '代码已更新 1');

  // 6d) v0.9.3 auto-open scope: a manual refresh keeps what the user opened/
  //     closed; a main-view workspace switch starts fresh — only the first
  //     repo of the NEW list is expanded, every other group collapsed.
  const refreshBtn = () => findAll(tree, byClass('dsh-tools-scIconBtn')).find((b) => b.props.title === '刷新');
  const headMain = () => findAll(tree, byClass('dsh-tools-scGroupHeadMain'))[0];
  if (findAll(tree, byClass('dsh-tools-scFiles')).length > 0) headMain().props.onClick();
  await settle(); await step();
  check('precondition: group collapsed by the user', findAll(tree, byClass('dsh-tools-scFiles')).length === 0);
  const reposBefore = calls.filter((c) => c.method === 'sc.repos').length;
  check('title-row refresh button present', refreshBtn() !== undefined);
  refreshBtn().props.onClick();
  await settle(); await settle(); await settle();
  tree = render();
  check('manual refresh rescans', calls.filter((c) => c.method === 'sc.repos').length === reposBefore + 1);
  check('manual refresh keeps the group collapsed (no re-open)',
    findAll(tree, byClass('dsh-tools-scFiles')).length === 0 && openChevs(tree).length === 0);
  // Workspace switch: another main-view cwd, and the new list has two repos.
  const reposStub = stubs['sc.repos'];
  stubs['sc.repos'] = () => ({ ok: true, value: { roots: [], repos: [
    { id: 'C:/t/repo-a', name: 'repo-a', path: 'C:/t/repo-a' },
    { id: 'C:/t/repo-b', name: 'repo-b', path: 'C:/t/repo-b' },
  ], truncated: false } });
  fakeSessionsSnapshot = { byId: {
    s1: { id: 's1', cwd: 'D:/Workspace/personal/other', retainedBy: { mainView: 2 } },
    s2: fakeSessionsSnapshot.byId.s2,
  } };
  const reposBeforeSwitch = calls.filter((c) => c.method === 'sc.repos').length;
  sessionsChanged();
  await settle(); await step(); await settle();
  tree = render();
  const lastRepos = calls.filter((c) => c.method === 'sc.repos').at(-1);
  check('workspace switch rescans the new root',
    calls.filter((c) => c.method === 'sc.repos').length === reposBeforeSwitch + 1
    && lastRepos?.payload?.roots?.[0] === 'D:/Workspace/personal/other');
  const groupNames = () => findAll(tree, byClass('dsh-tools-scGroup'))
    .map((g) => findAll(g, byClass('dsh-tools-scRepoName'))[0]?.children[0]);
  check('two groups listed after the switch', groupNames().join(',') === 'repo-a,repo-b');
  const openNames = findAll(tree, byClass('dsh-tools-scGroup'))
    .filter((g) => openChevs(g).length > 0)
    .map((g) => findAll(g, byClass('dsh-tools-scRepoName'))[0]?.children[0]);
  check('workspace switch opens only the first repo of the new list', openNames.join(',') === 'repo-a');
  check('second repo stays collapsed', findAll(tree, byClass('dsh-tools-scFiles')).length === 1);
  // Put the fixture back (later sections render other components).
  stubs['sc.repos'] = reposStub;

  // 7) quick phrases: hidden overlay host injects an in-card row above the
  //    draft editor; pills build from the store and click inserts at the caret
  const phraseReg = registrations.find((r) => r.slot === 'conversation.input.overlay' && r.id === 'dsh-tools-phrases');
  check('phrase host slot registered', phraseReg !== undefined);
  const phraseTree = materialize(react, react.createElement(phraseReg.render, {}), 'ph', []);
  const hostSpan = findAll(phraseTree, byClass('dsh-tools-phraseHost'))[0];
  check('bootstrap host renders hidden', hostSpan !== undefined
    && hostSpan.props.style?.display === 'none');
  // Simulate the real DOM chain: host span -> slot-entry wrapper -> overlay
  // anchor -> composer card, with the draft editor nested one level inside
  // the card. The wrapper level is what broke v0.6.7's fixed "two hops up"
  // card lookup; attachBootstrap must find the card via closest().
  const fakeEd = fakeElement('div');
  const fakeEdHost = fakeElement('div'); fakeEdHost.appendChild(fakeEd);
  const fakeCardEl = fakeElement('div');
  fakeCardEl.querySelector = (sel) => (String(sel).includes('contenteditable') ? fakeEd : null);
  const fakeAnchorEl = fakeElement('div');
  const fakeEntryWrap = fakeElement('div');
  const fakeSpanEl = fakeElement('span');
  fakeSpanEl.closest = (sel) => (sel === '[data-composer-card]' ? fakeCardEl : null);
  fakeEntryWrap.appendChild(fakeSpanEl);
  fakeAnchorEl.appendChild(fakeEntryWrap);
  fakeCardEl.appendChild(fakeAnchorEl);
  fakeCardEl.appendChild(fakeEdHost);
  hostSpan.props.ref(fakeSpanEl);
  const phraseRow = fakeCardEl.children.find((c) => c.className === 'dsh-tools-phraseBar');
  check('in-card phrase row inserted above the draft editor',
    phraseRow !== undefined && phraseRow.parentElement === fakeCardEl
    && fakeCardEl.children.indexOf(phraseRow) < fakeCardEl.children.indexOf(fakeEdHost));
  check('two phrase pills built', phraseRow !== undefined && phraseRow.children.length === 2
    && phraseRow.children[0].textContent === '使用 skill 优化'
    && phraseRow.style.display === '');
  execCommands.length = 0;
  const pillBtn = phraseRow.children[0];
  pillBtn.closest = (sel) => (sel === '[data-composer-card]' ? fakeCardEl : null);
  pillBtn.listeners.click[0]();
  check('pill click inserts text at caret (no selectAll)',
    execCommands.length === 1 && execCommands[0][0] === 'insertText' && execCommands[0][2] === '使用 skill 优化');

  // 7b) re-insert guard: a React re-render that drops the row puts it back
  const guardObserver = moInstances[moInstances.length - 1];
  check('row guard watches the card', guardObserver !== undefined && guardObserver.live === true);
  fakeCardEl.children.splice(fakeCardEl.children.indexOf(phraseRow), 1);
  phraseRow.parentElement = null;
  guardObserver.trigger();
  check('dropped row re-inserts above the draft editor',
    fakeCardEl.children.indexOf(phraseRow) !== -1
    && fakeCardEl.children.indexOf(phraseRow) < fakeCardEl.children.indexOf(fakeEdHost));

  // 8) settings panel: phrases editor round-trips through settings.set
  const settingsReg = registrations.find((r) => r.slot === 'settings.section' && r.id === 'dsh-tools');
  check('settings panel registered', settingsReg !== undefined);
  let panelTree = materialize(react, react.createElement(settingsReg.render, {}), 'sp', []);
  await runEffectsPanel(panelTree);
  panelTree = materialize(react, react.createElement(settingsReg.render, {}), 'sp', []);
  const phraseInputs = findAll(panelTree, byClass('dsh-tools-phraseInput'));
  check('phrase editor shows stored phrases', phraseInputs.length === 2 && phraseInputs[0].props.value === '使用 skill 优化');
  const phraseAddBtn = findAll(panelTree, byClass('dsh-tools-scBtn')).find((b) => b.children.some((c) => c.children?.[0] === '添加常用语'));
  check('phrase add button present', phraseAddBtn !== undefined);

  // 8b) phrase editor round-trip drives the live row (store sync)
  const removeBtns = findAll(panelTree, byClass('dsh-tools-scRootRemove'));
  check('phrase remove buttons present', removeBtns.length === 2);
  removeBtns[0].props.onClick();
  panelTree = materialize(react, react.createElement(settingsReg.render, {}), 'sp', []);
  findAll(panelTree, byClass('dsh-tools-primary'))[0].props.onClick();
  await settle(); await settle();
  const setCalls = calls.filter((c) => c.method === 'settings.set');
  const lastSet = setCalls[setCalls.length - 1];
  check('saving one removed phrase round-trips',
    Array.isArray(lastSet?.payload?.phrases) && lastSet.payload.phrases.length === 1);
  check('row shrinks to one pill', phraseRow.children.length === 1 && phraseRow.style.display === '');
  findAll(panelTree, byClass('dsh-tools-scRootRemove'))[0].props.onClick();
  panelTree = materialize(react, react.createElement(settingsReg.render, {}), 'sp', []);
  findAll(panelTree, byClass('dsh-tools-primary'))[0].props.onClick();
  await settle(); await settle();
  const setCalls2 = calls.filter((c) => c.method === 'settings.set');
  check('saving empty phrases round-trips',
    setCalls2[setCalls2.length - 1]?.payload?.phrases?.length === 0);
  check('empty store hides the in-card row', phraseRow.style.display === 'none');
  const addBtn2 = findAll(panelTree, byClass('dsh-tools-scBtn')).find((b) => b.children.some((c) => c?.children?.[0] === '添加常用语'));
  addBtn2.props.onClick();
  panelTree = materialize(react, react.createElement(settingsReg.render, {}), 'sp', []);
  findAll(panelTree, byClass('dsh-tools-phraseInput'))[0].props.onChange({ target: { value: '再来一条' } });
  panelTree = materialize(react, react.createElement(settingsReg.render, {}), 'sp', []);
  findAll(panelTree, byClass('dsh-tools-primary'))[0].props.onClick();
  await settle(); await settle();
  check('re-added phrase shows in the in-card row',
    phraseRow.style.display === '' && phraseRow.children.length === 1
    && phraseRow.children[0].textContent === '再来一条');

  // 7c) usage chip: wide row with formatted total, rail icon variant, and a
  //     body-level popover with buckets/chart/meta opened on click
  const usageTree = () => materialize(react, react.createElement(usageReg.render, { wide: true }), 'u', []);
  let chipTree = usageTree();
  await runEffectsPanel();           // mount effect -> usageStore.ensure()
  chipTree = usageTree();            // re-render with SWR data
  const chipBtn = findAll(chipTree, byClass('dsh-tools-usageChip'))[0];
  check('wide chip renders button with aria hooks', chipBtn !== undefined
    && chipBtn.props['aria-haspopup'] === 'dialog' && chipBtn.props['aria-expanded'] === 'false');
  const labelSpan = findAll(chipTree, byClass('dsh-tools-usageChipLabel'))[0];
  const valueSpan = findAll(chipTree, byClass('dsh-tools-usageChipValue'))[0];
  check('wide chip shows 今日 + compact total', labelSpan?.children?.[0] === '今日'
    && valueSpan?.children?.[0] === '1.23M');
  const dotSpan = findAll(chipTree, byClass('dsh-tools-usageChipDot'))[0];
  check('wide chip shows a live status dot (usage today)',
    String(dotSpan?.props?.className) === 'dsh-tools-usageChipDot is-live'
    && String(chipBtn?.props?.className) === 'dsh-tools-usageChip');
  const usageCalls0 = calls.filter((c) => c.method === 'usage.today').length;
  check('mount fetched usage once', usageCalls0 === 1, `calls=${usageCalls0}`);
  const railTree = materialize(react, react.createElement(usageReg.render, { wide: false }), 'ur', []);
  const railBtn = findAll(railTree, byClass('dsh-tools-usageChip'))[0];
  check('rail variant is icon-only', String(railBtn?.props?.className).includes('is-rail')
    && findAll(railTree, byClass('dsh-tools-usageChipValue')).length === 0);
  check('rail variant has no status dot', findAll(railTree, byClass('dsh-tools-usageChipDot')).length === 0);
  // The button uses an object ref; point it at a live stand-in node so the
  // imperative popover anchor resolves during the click.
  const chipNode = fakeElement('button');
  chipBtn.props.ref.current = chipNode;
  chipBtn.props.onClick({ stopPropagation() {} });
  await settle(); await settle();
  const domFindAll = (node, pred, found = []) => {
    if (pred(node)) found.push(node);
    for (const child of node.children ?? []) domFindAll(child, pred, found);
    return found;
  };
  const byDomClass = (cls) => (node) => String(node?.className ?? '').split(/\s+/).includes(cls);
  const pop = sandbox.document.body.children.find((c) => c.className === 'dsh-tools-usagePop');
  check('click opens popover into body', pop !== undefined && pop.parentElement === sandbox.document.body);
  const popRows = pop ? pop.children : [];
  check('popover shows compact total', popRows.some((row) => (row._text ?? '').includes('1.23M')
    || (row.children ?? []).some((c) => (c._text ?? '').includes('1.23M'))));
  const bucketRows = domFindAll(pop, byDomClass('dsh-tools-usageBucketRow'));
  check('popover bucket rows', bucketRows.length === 4, `rows=${bucketRows.length}`);
  const chart = popRows.find(byDomClass('dsh-tools-usageChart'));
  const chartCols = chart ? domFindAll(chart, byDomClass('dsh-tools-usageCol')) : [];
  check('popover chart has 7 columns', chartCols.length === 7
    && String(chartCols[6].className).includes('is-today'));
  const chartTags = chart ? domFindAll(chart, byDomClass('dsh-tools-usageColTag')) : [];
  check('chart tags show weekdays + 今', chartTags.length === 7 && (chartTags[6]._text ?? '') === '今'
    && (chartTags[0]._text ?? '').length >= 1, `last=${chartTags[6]?._text}`);
  const tipEl = chart ? domFindAll(chart, byDomClass('dsh-tools-usageTip'))[0] : undefined;
  const tipOpen = () => String(tipEl?.className ?? '').includes('is-open');
  (chartCols[6]?.listeners?.mouseenter ?? []).forEach((fn) => fn());
  const tipText = tipEl ? domFindAll(tipEl, () => true).map((n) => n._text ?? '').join('|') : '';
  check('hover opens instant tooltip with values', tipOpen() && tipText.includes('1.23M')
    && tipText.includes('请求') && tipText.includes('今日'), `text=${tipText}`);
  (chartCols[6]?.listeners?.mouseleave ?? []).forEach((fn) => fn());
  check('leave closes tooltip', !tipOpen());
  check('popover meta mentions requests', domFindAll(pop, (n) => (n._text ?? '').includes('请求')).length > 0);
  const forced = calls.filter((c) => c.method === 'usage.today' && c.payload?.force === true);
  check('opening forces a refresh', forced.length >= 1, `forced=${forced.length}`);
  chipTree = usageTree();
  check('aria-expanded reflects open state',
    findAll(chipTree, byClass('dsh-tools-usageChip'))[0]?.props['aria-expanded'] === 'true');
  check('open chip carries the is-open class',
    String(findAll(chipTree, byClass('dsh-tools-usageChip'))[0]?.props.className) === 'dsh-tools-usageChip is-open');
  (windowListeners.keydown ?? []).forEach((fn) => fn({ key: 'Escape', stopPropagation() {} }));
  check('Escape closes the popover',
    sandbox.document.body.children.find((c) => c.className === 'dsh-tools-usagePop') === undefined);
  chipTree = usageTree();
  check('closed chip drops the is-open class',
    String(findAll(chipTree, byClass('dsh-tools-usageChip'))[0]?.props.className) === 'dsh-tools-usageChip');
  chipTree = usageTree();
  check('aria-expanded resets after close',
    findAll(chipTree, byClass('dsh-tools-usageChip'))[0]?.props['aria-expanded'] === 'false');

  // 7d) Mode switch chip (v0.13.0): lives in the session header actions, only
  //     where the built-in picker is locked (started, non-blank Session). The
  //     menu renders in place here (react-dom is not loadable in this harness,
  //     so createPortal is null) and the notice pill dismisses through
  //     window.setTimeout, which the sandbox fires on the next microtask — so
  //     effects run synchronously (runEffectsSync) and the tree is read before
  //     the microtask gets a chance.
  const runEffectsSync = () => {
    for (const inst of react.instances.values()) {
      for (const slot of inst.slots.values()) if (slot.kind === 'effect' && slot.value?.fn) { try { slot.value.fn(); } catch { /* surfaces on render */ } }
    }
  };
  const modeProps = (values, running = false, sessionId = 's1') => ({
    sessionId,
    useSessions: (sel) => sel({ byId: { [sessionId]: { projectionValues: values } } }),
    useSession: (sel) => sel({ running }),
  });
  const locked = { agentPreset: 'standard', agentPresetSelectable: false, sessionListMetadata: { blank: false } };
  const modeTree = (props, key = 'm') => materialize(react, react.createElement(modeReg.render, props), key, []);
  let mTree = modeTree(modeProps(locked));
  check('mode chip renders before the roster loads (projected id resolved to its shipped name)',
    mTree !== null && findAll(mTree, byClass('dsh-tools-modeChip'))[0]?.props.title === '切换模式 · 当前：标准模式');
  const listCalls0 = calls.filter((c) => c.method === 'mode.list').length;
  await runEffectsPanel();
  check('mount listed the modes for the Session', calls.filter((c) => c.method === 'mode.list').length === listCalls0 + 1
    && calls.filter((c) => c.method === 'mode.list').pop()?.payload?.sessionId === 's1');
  mTree = modeTree(modeProps(locked));
  const modeChip = () => findAll(mTree, byClass('dsh-tools-modeChip'))[0];
  check('mode chip shows the roster name and listbox hooks',
    modeChip()?.props['aria-haspopup'] === 'listbox' && modeChip()?.props['aria-expanded'] === 'false'
    && modeChip()?.children[1]?.children?.[0] === '切换模式' && modeChip()?.props.title === '切换模式 · 当前：标准模式'
    && findAll(mTree, byClass('dsh-tools-modeMenu')).length === 0);
  // Hidden variants: picker still unlocked, blank Session, no other mode,
  // and a Session that is not live.
  check('unlocked picker (agentPresetSelectable) → no chip',
    modeTree(modeProps({ ...locked, agentPresetSelectable: true }), 'm-unlocked') === null);
  check('blank Session → no chip',
    modeTree(modeProps({ ...locked, sessionListMetadata: { blank: true } }), 'm-blank') === null);
  const rosterBefore = modeRoster;
  modeRoster = { ...rosterBefore, presets: rosterBefore.presets.slice(0, 1) };
  let mSolo = modeTree(modeProps(locked, false, 's-solo'), 'm-solo');
  await runEffectsPanel();
  mSolo = modeTree(modeProps(locked, false, 's-solo'), 'm-solo');
  check('single mode → chip hidden', mSolo === null);
  modeRoster = { ...rosterBefore, current: 'creative' };
  const mCur = modeTree(modeProps(locked, false, 's-cur'), 'm-cur');
  await runEffectsPanel();
  const mCurLoaded = modeTree(modeProps(locked, false, 's-cur'), 'm-cur');
  check('current mode comes from the roster (creative)',
    mCur !== null && findAll(mCurLoaded, byClass('dsh-tools-modeChip'))[0]?.props.title === '切换模式 · 当前：创造模式');
  modeRoster = rosterBefore;
  const modeMenu = () => findAll(mTree, byClass('dsh-tools-modeMenu'))[0];
  const modeOptions = () => findAll(mTree, byClass('dsh-tools-modeOption'));
  const noticePill = () => findAll(mTree, byClass('dsh-tools-modeNotice'))[0];
  // Render → run the freshly stored effects (anchor measurement, notice
  // timer) → render again, all before any microtask (the sandbox timer) runs.
  const refreshSync = () => {
    mTree = modeTree(modeProps(locked));
    runEffectsSync();
    mTree = modeTree(modeProps(locked));
  };
  // Open the menu: the chip's object ref must point at a live node so the
  // anchored rect can be measured.
  modeChip().props.ref.current = fakeElement('button');
  const listCalls1 = calls.filter((c) => c.method === 'mode.list').length;
  modeChip().props.onClick();
  check('opening refreshes the roster', calls.filter((c) => c.method === 'mode.list').length > listCalls1);
  await settle(); await settle();
  refreshSync();
  check('click opens the menu under the chip with aria-expanded',
    modeChip()?.props['aria-expanded'] === 'true' && modeMenu()?.props.role === 'listbox'
    && modeMenu()?.props.style?.left === '8px' && modeMenu()?.props.style?.top === '312px');
  check('menu lists every mode, current one marked and disabled',
    modeOptions().length === 2
    && String(modeOptions()[0]?.props.className).includes('is-current') && modeOptions()[0]?.props.disabled === true
    && modeOptions()[0]?.props['aria-selected'] === 'true'
    // The current row's only mark is the trailing check (native picker style).
    && modeOptions()[0]?.children?.at(-1)?.props?.className === 'dsh-tools-modeOptionCheck'
    && modeOptions()[1]?.children?.at(-1)?.props?.className === 'dsh-tools-modeOptionCheck'
    && findAll(mTree, (n) => n.children[0] === '当前').length === 0
    && modeOptions()[1]?.props.disabled === false);
  check('menu shows names, descriptions and the next-turn hint',
    findAll(mTree, byClass('dsh-tools-modeOptionName')).map((n) => n.children[0]).join(',') === '标准模式,创造模式'
    && findAll(mTree, byClass('dsh-tools-modeOptionDesc')).map((n) => n.children[0]).join('|') === '默认的均衡模式|更大胆的方案探索'
    && findAll(mTree, byClass('dsh-tools-modeNote'))[0]?.children[0] === '切换后从下一轮对话开始生效');
  // Broken presets are listed but not pickable.
  modeRoster = { ...rosterBefore, presets: [...rosterBefore.presets, { id: 'broken-one', name: '坏模式', broken: 'Tool "x" is not available' }] };
  await runEffectsPanel();
  refreshSync();
  const brokenOpt = modeOptions().find((n) => String(n.props.className).includes('is-broken'));
  check('broken mode is listed as unavailable and disabled',
    brokenOpt?.props.disabled === true && brokenOpt?.props.title === 'Tool "x" is not available'
    && findAll(brokenOpt, byClass('dsh-tools-modeTag')).some((n) => n.children[0] === '不可用'));
  const switchCalls0 = modeSwitchCalls.length;
  modeOptions().find((n) => !n.props.disabled && n !== modeOptions()[0]).props.onClick(); // creative
  await settle(); await settle();
  check('picking a mode calls mode.switch with the Session and the preset',
    modeSwitchCalls.length === switchCalls0 + 1 && modeSwitchCalls[switchCalls0]?.sessionId === 's1'
    && modeSwitchCalls[switchCalls0]?.agentPreset === 'creative');
  refreshSync();
  check('switch closes the menu and shows the ok pill',
    modeMenu() === undefined && modeChip()?.props['aria-expanded'] === 'false'
    && String(noticePill()?.props.className).includes('is-ok') && noticePill()?.children[0] === '已切换到「创造模式」，下一轮生效');
  check('chip now shows the new current mode', modeChip()?.props.title === '切换模式 · 当前：创造模式');
  // Dismiss pill through the sandbox timer (microtask), then re-render.
  await settle();
  mTree = modeTree(modeProps(locked));
  check('notice pill disappears on its own', noticePill() === undefined);
  // Switch back: the other mode is now the enabled option.
  modeChip().props.ref.current = fakeElement('button');
  modeChip().props.onClick();
  await settle(); await settle();
  refreshSync();
  const sameCalls0 = modeSwitchCalls.length;
  check('menu marks the new current mode', modeOptions()[1]?.props.disabled === true
    && String(modeOptions()[1]?.props.className).includes('is-current')
    && modeOptions()[0]?.props.disabled === false);
  modeOptions()[0].props.onClick(); // standard is the other one now
  await settle(); await settle();
  refreshSync();
  check('switch back works and the pill names the mode',
    modeSwitchCalls.length === sameCalls0 + 1 && modeSwitchCalls[sameCalls0]?.agentPreset === 'standard'
    && noticePill()?.children[0] === '已切换到「标准模式」，下一轮生效');
  // A running turn: the roster flags it (warn note) and the Host rejects the
  // switch with turn-running (error note + retry).
  modeRoster = { ...rosterBefore, running: true };
  await settle();                                   // let the previous pill's timer fire
  modeChip().props.ref.current = fakeElement('button');
  modeChip().props.onClick();
  await settle(); await settle();
  refreshSync();
  check('running turn → warn note in the menu',
    String(findAll(mTree, byClass('dsh-tools-modeNote'))[0]?.props.className).includes('is-warn')
    && findAll(mTree, byClass('dsh-tools-modeNote'))[0]?.children[0] === '当前回合运行中，结束后才能切换');
  modeSwitchFail = { code: 'turn-running', message: '当前回合运行中，结束后才能切换' };
  const switchCalls1 = modeSwitchCalls.length;
  modeOptions().find((n) => !n.props.disabled).props.onClick();
  await settle(); await settle();
  refreshSync();
  check('turn-running keeps the menu open with the Host message and a retry button',
    modeSwitchCalls.length === switchCalls1 + 1 && modeMenu() !== undefined
    && String(findAll(mTree, byClass('dsh-tools-modeNote')).find((n) => String(n.props.className).includes('is-error'))?.children[0]?.children?.[0]) === '当前回合运行中，结束后才能切换'
    && findAll(mTree, byClass('dsh-tools-modeRetry')).length === 1);
  (windowListeners.keydown ?? []).forEach((fn) => fn({ key: 'Escape', stopPropagation() {} }));
  mTree = modeTree(modeProps(locked));
  check('Escape closes the menu', modeMenu() === undefined && modeChip()?.props['aria-expanded'] === 'false');
  modeRoster = rosterBefore;
  // Shipped presets publish no `name`: standard/chat/ptc/minimal/cordis resolve
  // through the built-in copy (the agent-preset plugin's fold), while a
  // user-authored preset keeps its own name/description.
  const shippedRoster = {
    current: 'cordis', running: false,
    presets: [{ id: 'standard' }, { id: 'chat' }, { id: 'ptc' }, { id: 'minimal' }, { id: 'cordis' },
      { id: 'computer-use', name: '电脑操控', description: 'Windows 桌面操控子智能体' }],
  };
  const shippedCopy = [
    '处理代码、文件和资料，适合大多数任务。Agent 会按需使用检索、编辑和终端等工具。',
    '接近 DeepSeek 网页端的对话体验：按需联网搜索、阅读链接后作答。不读写文件，也不运行命令。',
    '包含标准模式的所有能力，更适合批量调用工具，并对结果进行筛选、整理、去重、统计或汇总的任务。',
    'Agent 使用终端和图片读取工具，并支持上下文压缩，适合测试和对比其基础表现。',
    '用对话定制 DSH：让 Agent 编写插件，添加新功能或界面；也能组合工具和提示词，创建自己的模式。',
    'Windows 桌面操控子智能体',
  ];
  modeRoster = shippedRoster;
  const shipProps = modeProps({ ...locked, agentPreset: 'cordis' }, false, 's-ship');
  let mShip = modeTree(shipProps, 's-ship');
  await runEffectsPanel();
  mShip = modeTree(shipProps, 's-ship');
  const shipChip = () => findAll(mShip, byClass('dsh-tools-modeChip'))[0];
  const shipOpts = () => findAll(mShip, byClass('dsh-tools-modeOption'));
  check('shipped preset ids resolve to their localized names in the chip title',
    shipChip()?.props.title === '切换模式 · 当前：创造模式');
  shipChip().props.ref.current = fakeElement('button');
  shipChip().props.onClick();
  await settle(); await settle();
  mShip = modeTree(shipProps, 's-ship');
  runEffectsSync();
  mShip = modeTree(shipProps, 's-ship');
  check('menu shows shipped names and descriptions; a custom preset keeps its own copy',
    findAll(mShip, byClass('dsh-tools-modeOptionName')).map((n) => n.children[0]).join(',') === '标准模式,聊天模式,PTC 模式,极简模式,创造模式,电脑操控'
    && findAll(mShip, byClass('dsh-tools-modeOptionDesc')).map((n) => n.children[0]).join('|') === shippedCopy.join('|')
    && shipOpts().length === 6 && shipOpts()[4]?.props.disabled === true && shipOpts()[4]?.props.title === shippedCopy[4]
    && shipOpts()[5]?.props.title === shippedCopy[5]);
  const shipCalls0 = modeSwitchCalls.length;
  shipOpts()[0].props.onClick(); // standard
  await settle(); await settle();
  mShip = modeTree(shipProps, 's-ship');
  runEffectsSync();
  mShip = modeTree(shipProps, 's-ship');
  check('picking a shipped preset names it in the pill and the chip title',
    modeSwitchCalls.length === shipCalls0 + 1 && modeSwitchCalls[shipCalls0]?.agentPreset === 'standard'
    && findAll(mShip, byClass('dsh-tools-modeNotice'))[0]?.children[0] === '已切换到「标准模式」，下一轮生效'
    && shipChip()?.props.title === '切换模式 · 当前：标准模式');
  modeRoster = rosterBefore;
  // Roster failure (other than session-not-live): the menu keeps a retry.
  const listStub = stubs['mode.list'];
  stubs['mode.list'] = () => ({ ok: false, error: { code: 'agent-preset/not-found', message: 'Unknown agent preset' } });
  let mErr = modeTree(modeProps(locked, false, 's-err'), 'm-err');
  await runEffectsPanel();
  mErr = modeTree(modeProps(locked, false, 's-err'), 'm-err');
  check('roster failure keeps the chip (so the user can retry)',
    findAll(mErr, byClass('dsh-tools-modeChip')).length === 1);
  findAll(mErr, byClass('dsh-tools-modeChip'))[0].props.ref.current = fakeElement('button');
  findAll(mErr, byClass('dsh-tools-modeChip'))[0].props.onClick();
  await settle(); await settle();
  mErr = modeTree(modeProps(locked, false, 's-err'), 'm-err');
  runEffectsSync();
  mErr = modeTree(modeProps(locked, false, 's-err'), 'm-err');
  check('menu shows the list error with retry', findAll(mErr, byClass('dsh-tools-modeState'))[0]?.children[0]?.children?.[0] === '模式列表读取失败'
    && findAll(mErr, byClass('dsh-tools-modeRetry')).length === 1);
  stubs['mode.list'] = () => ({ ok: false, error: { code: 'session-not-live', message: 'Session is not live' } });
  await runEffectsPanel();
  mErr = modeTree(modeProps(locked, false, 's-err'), 'm-err');
  check('session-not-live → chip hidden', mErr === null);
  stubs['mode.list'] = listStub;

  // 8a3) Auto suggested reply (v0.9.0, reworked in v0.11.0): the composer
  // component only renders what the factory-scope tracker holds. The tracker
  // follows the GLOBAL per-Session status snapshot (useSessionStatus), so a
  // turn that ends while the Session's composer is gone (switched away,
  // remounting) still gets its draft and the next instance shows it. The
  // composer card / overlay anchor / editor are fake DOM nodes wired by hand
  // (closest + querySelector).
  const ghostReg = registrations.find((r) => r.id === 'dsh-tools-auto-suggest');
  check('auto-suggest registered on the composer overlay', ghostReg?.slot === 'conversation.input.overlay');
  const editorNode = fakeElement('div');
  editorNode.setAttribute('contenteditable', 'true');
  editorNode.getBoundingClientRect = () => ({ top: 300, left: 14, bottom: 336, right: 600, width: 586, height: 36 });
  const hostNode = fakeElement('div');
  hostNode.getBoundingClientRect = () => ({ top: 288, left: 0, bottom: 288, right: 620, width: 620, height: 0 });
  const cardNode = fakeElement('div');
  cardNode.querySelector = (sel) => (sel === '[data-composer-overlay]' ? hostNode
    : sel === '[contenteditable="true"]' || sel === '[contenteditable]' ? editorNode : null);
  cardNode.contains = (node) => node === editorNode || node === cardNode;
  const bootstrapNode = fakeElement('span');
  bootstrapNode.closest = (sel) => (sel === '[data-composer-card]' ? cardNode : null);
  // The shell publishes a NEW Map per status change; `sessionSnapshots` are
  // the per-Session `useSession` snapshots, `statusSnapshot` the global one.
  let statusSnapshot = new Map();
  const publishStatus = (entries) => { statusSnapshot = new Map(entries); };
  const sessionSnapshots = { s2: { running: false }, s3: { running: false } };
  const inputState = { draft: '' };
  const setDraftCalls = [];
  const ghostPropsFor = (id) => ({
    sessionId: id,
    useSession: (select) => select(sessionSnapshots[id]),
    useSessionStatus: (select) => select(statusSnapshot),
    useInput: (select) => select(inputState),
    inputActions: { setDraft: (text) => { setDraftCalls.push(text); inputState.draft = text; } },
  });
  const ghostInstances = () => [...react.instances].filter(([key]) => key.startsWith('GhostHost#'));
  // Like React: the cleanup returned by the previous run of an effect fires
  // before the body re-runs. MiniReact replaces slot.value on every render,
  // so the cleanups live per hook index on the instance.
  const runGhostEffect = (inst, index, slot) => {
    if (slot.kind !== 'effect' || !slot.value?.fn) return;
    inst.cleanups ??= [];
    if (typeof inst.cleanups[index] === 'function') {
      try { inst.cleanups[index](); } catch (error) { console.error('FAIL ghost cleanup:', error); process.exitCode = 1; }
    }
    let cleanup = null;
    try { cleanup = slot.value.fn(); } catch (error) { console.error('FAIL ghost effect:', error); process.exitCode = 1; }
    inst.cleanups[index] = typeof cleanup === 'function' ? cleanup : null;
  };
  const runGhostEffects = async () => {
    for (const [, inst] of ghostInstances()) {
      for (const [index, slot] of inst.slots.entries()) runGhostEffect(inst, index, slot);
    }
    await settle(); await settle();
  };
  let lastGhostTree = null;
  const renderGhost = async (props = ghostPropsFor('s2')) => {
    const tree = materialize(react, react.createElement(ghostReg.render, props), 'ghost', []);
    lastGhostTree = tree;
    const hostSpan = findAll(tree, byClass('dsh-tools-ghostHost'))[0];
    hostSpan.props.ref(bootstrapNode);   // materialize's stand-in has no card → re-point
    await runGhostEffects();
    return tree;
  };
  // A real unmount: effect cleanups run, the ref detaches (ghost node
  // removed) and the instance is forgotten — the next render is a remount.
  const unmountGhost = () => {
    findAll(lastGhostTree, byClass('dsh-tools-ghostHost'))[0]?.props.ref(null);
    for (const [, inst] of ghostInstances()) {
      for (const cleanup of inst.cleanups ?? []) {
        if (typeof cleanup !== 'function') continue;
        try { cleanup(); } catch (error) { console.error('FAIL ghost cleanup:', error); process.exitCode = 1; }
      }
    }
    react.instances.forEach((_, key) => { if (key.startsWith('GhostHost#')) react.instances.delete(key); });
  };
  const ghostEl = () => hostNode.children.find((c) => c.className === 'dsh-tools-ghost');
  const autoCalls = () => calls.filter((c) => c.method === 'suggest.auto');
  const beacons = (tag) => calls.filter((c) => c.method === 'debug.beacon' && c.payload?.tag === tag).map((c) => c.payload);

  // a) mounted while the turn is running
  publishStatus([['s2', { running: true }]]);
  sessionSnapshots.s2.running = true;
  await renderGhost();
  check('no request while the turn is running', autoCalls().length === 0);
  check('ghost node created hidden in the overlay anchor', ghostEl()?.hidden === true && ghostEl()?.children.length === 2);
  const firstMount = beacons('autoSuggest-mount').at(-1);
  check('mount beacon: first instance, running, no predecessor',
    firstMount?.s === 1 && firstMount?.running === true && firstMount?.live === 0 && firstMount?.gap === null);
  check('alive beacon carries the session number', beacons('autoSuggest-alive').at(-1)?.s === 1
    && beacons('autoSuggest-alive').at(-1)?.flag === true);

  // b) the turn ends while the user stayed: both detectors see it, one request
  publishStatus([['s2', { running: false }]]);
  sessionSnapshots.s2.running = false;
  await renderGhost();
  check('turn end requests exactly one suggestion', autoCalls().length === 1, `calls=${autoCalls().length}`);
  check('request carries sessionId/lang and a DOM fallback', autoCalls()[0]?.payload?.sessionId === 's2'
    && autoCalls()[0]?.payload?.lang === 'zh' && typeof autoCalls()[0]?.payload?.lastReply === 'string');
  const stayEnds = beacons('autoSuggest-turn-end');
  check('turn-end beacons: one watched edge, the echo of the other path not watched',
    stayEnds.length === 2 && stayEnds.filter((e) => e.watched === true).length === 1 && stayEnds.every((e) => e.s === 1 && e.live === 1));
  await renderGhost();                                   // tracker holds the draft → show
  check('ghost shows the drafted text when the composer is empty', ghostEl()?.hidden === false
    && ghostEl()?.firstChild?.textContent === '好的，我先看一下这个分支规则。');
  check('ghost aligned to the editor line and labelled', ghostEl()?.style?.top === '12px'
    && ghostEl()?.style?.left === '14px' && ghostEl()?.title?.includes('Tab'));
  check('keycap rendered', ghostEl()?.children?.[1]?.textContent === 'Tab');
  check('show beacon reports the session number and the draft age',
    beacons('autoSuggest-show').at(-1)?.s === 1 && typeof beacons('autoSuggest-show').at(-1)?.age === 'number');
  await renderGhost();                                   // re-run effects: still one request
  check('no duplicate request on re-render', autoCalls().length === 1);
  // Tab inside the editor accepts the ghost through inputActions.setDraft.
  let prevented = 0;
  const tabTarget = { closest: (sel) => (sel === '[data-composer-card]' ? cardNode
    : sel === '[contenteditable="true"]' ? editorNode : null) };
  (documentListeners.keydown ?? []).forEach((fn) => fn({
    key: 'Tab', target: tabTarget, preventDefault() { prevented += 1; }, stopPropagation() {},
  }));
  check('Tab accepts the suggestion into the input', prevented === 1 && setDraftCalls.length === 1
    && setDraftCalls[0] === '好的，我先看一下这个分支规则。');
  await renderGhost();                                   // draft non-empty → dismissed
  check('ghost hides once the draft has text', ghostEl()?.hidden === true);
  inputState.draft = '';
  await renderGhost();
  check('dismissed suggestion does not come back after clearing', ghostEl()?.hidden === true);
  // Tab with no visible ghost must fall through untouched.
  (documentListeners.keydown ?? []).forEach((fn) => fn({
    key: 'Tab', target: tabTarget, preventDefault() { prevented += 1; }, stopPropagation() {},
  }));
  check('Tab is untouched without a suggestion', prevented === 1 && setDraftCalls.length === 1);

  // c) switched away before the turn ended, back after it: the draft is
  //    waiting (the v0.11.0 fix for "时灵时不灵").
  publishStatus([['s2', { running: true }]]);
  sessionSnapshots.s2.running = true;                   // next turn starts while s2 is on screen
  await renderGhost();
  check('new turn on screen: no request yet', autoCalls().length === 1);
  unmountGhost();                                        // user switches away (composer gone)
  publishStatus([['s2', { running: false }]]);          // the turn ends with nobody watching
  sessionSnapshots.s2.running = false;
  check('turn end with no composer mounted: nothing requested yet', autoCalls().length === 1);
  await renderGhost(ghostPropsFor('s3'));                // another Session's composer feeds the snapshot
  check("the away Session's turn end is requested through the global snapshot",
    autoCalls().length === 2 && autoCalls()[1]?.payload?.sessionId === 's2');
  const awayEnd = beacons('autoSuggest-turn-end').at(-1);
  check('turn-end beacon: status path, watched, no live composer',
    awayEnd?.source === 'status' && awayEnd?.watched === true && awayEnd?.live === 0 && awayEnd?.s === 1);
  check('the idle Session itself is not billed', !autoCalls().some((c) => c.payload?.sessionId === 's3'));
  await renderGhost(ghostPropsFor('s3'));                // let the async draft land
  unmountGhost();                                        // back to the first Session
  await renderGhost(ghostPropsFor('s2'));
  check('switching back shows the draft without a new request', ghostEl()?.hidden === false && autoCalls().length === 2);
  const backMount = beacons('autoSuggest-mount').at(-1);
  check('mount beacon: predecessor gap measured, idle at mount',
    backMount?.s === 1 && backMount?.running === false && typeof backMount?.gap === 'number');

  // d) the composer is remounted right at the turn end (controller rebind,
  //    hot reload): the new instance mounts idle and never sees the falling
  //    edge itself — the tracker still does.
  publishStatus([['s2', { running: true }]]);
  sessionSnapshots.s2.running = true;
  await renderGhost();
  check('third turn on screen: no request yet', autoCalls().length === 2);
  unmountGhost();
  publishStatus([['s2', { running: false }]]);          // ends during the gap
  sessionSnapshots.s2.running = false;
  await renderGhost();                                   // remounts idle
  check('remount at the turn end still gets the draft', autoCalls().length === 3 && autoCalls()[2]?.payload?.sessionId === 's2');
  const remount = beacons('autoSuggest-mount').at(-1);
  check('remount beacon: same Session, tiny gap, idle at mount',
    remount?.s === 1 && remount?.running === false && typeof remount?.gap === 'number' && remount.gap < 1000);
  await renderGhost();
  check('the remounted composer shows the draft', ghostEl()?.hidden === false
    && ghostEl()?.firstChild?.textContent === '好的，我先看一下这个分支规则。');
  check('unmount beacon reports the instance lifetime', typeof beacons('autoSuggest-unmount').at(-1)?.life === 'number');

  // 8a2) ↑/↓ history recall writes through the composer bridge (official
  // setDraft) once the ghost component published InputActions; no selectAll +
  // insertText (whose stale Lexical selection could append instead of replace).
  {
    const histEditor = fakeElement('div');
    Object.defineProperty(histEditor, 'innerText', { value: '', writable: true, configurable: true });
    const histCard = fakeElement('div');
    histCard.querySelector = (sel) => (String(sel).includes('contenteditable') ? histEditor : null);
    histEditor.closest = (sel) => (sel === '[data-composer-card]' ? histCard : null);
    const rows = [
      { innerText: '删掉流程，停掉服务', querySelector: () => null, getAttribute: () => 'user' },
      { innerText: 'bugFix AICXV3-527', querySelector: () => null, getAttribute: () => 'user' },
    ];
    sandbox.document.querySelectorAll = () => rows;
    const press = (key) => {
      let preventedCount = 0;
      (documentListeners.keydown ?? []).forEach((fn) => fn({
        key, target: histEditor, preventDefault() { preventedCount += 1; }, stopPropagation() {},
        ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, defaultPrevented: false,
      }));
      return preventedCount;
    };
    const draftsBefore = setDraftCalls.length;
    execCommands.length = 0;
    const up1 = press('ArrowUp');
    check('↑ recalls the newest sent message through setDraft',
      up1 === 1 && setDraftCalls.length === draftsBefore + 1 && setDraftCalls.at(-1) === 'bugFix AICXV3-527');
    check('↑ recall uses no execCommand write', execCommands.every((c) => c[0] !== 'insertText'));
    histEditor.innerText = 'bugFix AICXV3-527';            // what setDraft rendered
    const up2 = press('ArrowUp');
    check('↑ again walks to the previous message (no duplication)',
      up2 === 1 && setDraftCalls.length === draftsBefore + 2 && setDraftCalls.at(-1) === '删掉流程，停掉服务');
    histEditor.innerText = '删掉流程，停掉服务';
    const down1 = press('ArrowDown');
    check('↓ walks back to the newer message', down1 === 1 && setDraftCalls.at(-1) === 'bugFix AICXV3-527');
    delete sandbox.document.querySelectorAll;
  }

  // 8b) Slot re-declaration race (cold page load): the renderer re-runs the inject
  // effect body while the previous entry's disposal is still pending, so the
  // second ctx.slots.register() throws "already has an entry with id". The body
  // must swallow that, retry shortly after, and never throw into the renderer.
  {
    const ghostSetup = slotSetups.find((s) => s.name === 'conversation.input.overlay' && /autoSuggest-inject/.test(String(s.setup)));
    check('auto-suggest inject setup captured', typeof ghostSetup?.setup === 'function');
    const liveGhostIds = () => registrations.filter((r) => r.id === 'dsh-tools-auto-suggest' && !r.unregistered);
    const before = liveGhostIds().length;
    const listenersBeforeRace = (documentListeners.keydown ?? []).length; // other features (history nav) also listen
    registerOverride = (reg) => {
      if (reg.id === 'dsh-tools-auto-suggest' && liveGhostIds().length > 0) {
        throw new Error('list slot "conversation.input.overlay" already has an entry with id "dsh-tools-auto-suggest"');
      }
    };
    // First registration attempt (old entry still live) → throws inside, retry scheduled.
    let retryDispose = null;
    let threw = null;
    try { retryDispose = ghostSetup.setup(); } catch (error) { threw = error; }
    check('re-declaration body does not throw into the renderer', threw === null);
    check('no new entry while the stale one is live', liveGhostIds().length === before);
    // The stale entry gets disposed (async in the real renderer) before the retry fires.
    registrations.filter((r) => r.id === 'dsh-tools-auto-suggest' && !r.unregistered).forEach((r) => { r.unregistered = true; });
    await new Promise((resolve) => setTimeout(resolve, 90));
    registerOverride = null;
    check('retry re-registered the ghost entry', liveGhostIds().length === 1);
    check('retry reports the duplicate through the beacon', calls.some((c) => c.method === 'debug.beacon' && c.payload?.tag === 'autoSuggest-register-retry'));
    const listenersAfterRace = (documentListeners.keydown ?? []).length;
    check('race keeps exactly one Tab listener registered', listenersAfterRace === listenersBeforeRace);
    // Disposing the re-declared body unregisters the retried entry and the listener.
    if (typeof retryDispose === 'function') retryDispose();
    check('dispose after retry unregisters the entry', liveGhostIds().length === 0);
    check('dispose after retry removes the Tab listener', (documentListeners.keydown ?? []).length === listenersBeforeRace - 1);
    // Leave a freshly registered ghost for the remaining checks (its disposer is
    // collected by the module cleanup through the original body run).
    ghostSetup.setup();
  }

  // 8b) HMR re-apply WITHOUT the previous cleanup (graph sync after a
  // reinstall, double refresh — the v0.9.0 "↑/↓ stuck" bug): two live history
  // listeners reset each other's recalled pointer through beforeinput, so
  // document-level listeners must stay single per window.
  {
    const keydownBefore = (documentListeners.keydown ?? []).length;
    const beforeInputBefore = (documentListeners.beforeinput ?? []).length;
    const mod2 = captured[0].factory((name) => {
      if (name === 'react') return react;
      throw new Error(`unexpected require: ${name}`);
    });
    const originalWarn = console.warn;
    console.warn = () => {};
    try { mod2.apply({ ...ctx, slots: { ...ctx.slots } }); } finally { console.warn = originalWarn; }
    await new Promise((resolve) => setTimeout(resolve, 90));
    check('re-apply without cleanup keeps one ↑/↓ history listener', (documentListeners.beforeinput ?? []).length === beforeInputBefore);
    check('re-apply without cleanup keeps one document keydown listener set', (documentListeners.keydown ?? []).length === keydownBefore);
    check('window slot holds the newest history instance', typeof sandbox.window.__dshToolsHistoryNav === 'function');
    check('window slot holds the newest Tab instance', typeof sandbox.window.__dshToolsGhostKeyDispose === 'function');
  }

  // 9) shared terminals (v0.10.0): second sidebarRightTabs fiber → guide
  //    entry order 6; pane lists terminals, "New" opens a console, the
  //    transcript rows render (AI row highlighted), Enter sends as the user.
  {
    const stTabsFiber = fibers.filter((f) => f.names.includes('sidebarRightTabs'))[1];
    check('shared terminal tabs fiber requested', stTabsFiber !== undefined);
    stTabsFiber.cb({ sidebarRightTabs: fakeTabs });
    // registerStUi captures `sessions` right before its `sidebarRightTabs`
    // fiber (default cwd for new terminals): hand it the same store the
    // source-control panel got.
    const stSessionsFiber = fibers[fibers.indexOf(stTabsFiber) - 1];
    check('shared terminal sessions fiber requested', stSessionsFiber?.names?.includes('sessions') === true);
    stSessionsFiber.cb({ sessions: { list: {
      getSnapshot: () => fakeSessionsSnapshot,
      subscribe: () => () => {},
    } } });
    const stDef = fakeTabs.defs.find((d) => d.id === 'dsh-tools-st');
    check('shared terminal type registered', stDef !== undefined && stDef.kind === 'dsh-tools-st');
    check('shared terminal guide entry shape', stDef?.guide?.[0]?.id === 'st' && stDef.guide[0].order === 6
      && typeof stDef.guide[0].title === 'function' && typeof stDef.guide[0].icon === 'function');
    const stPane = registrations.find((r) => r.slot === 'sidebar.right.pane.tab' && r.key === 'dsh-tools-st');
    check('shared terminal pane body registered', stPane !== undefined);
    const stRender = () => materialize(react, react.createElement(stPane.render, {}), '', []);
    const stListBefore = calls.filter((c) => c.method === 'st.list').length;
    let stTree = stRender(); await runEffects(); stTree = stRender();
    check('pane lists terminals on mount', calls.filter((c) => c.method === 'st.list').length > stListBefore);
    check('empty state shows title and hint',
      findAll(stTree, (n) => n.children[0] === '还没有共享终端')[0] !== undefined
      && findAll(stTree, (n) => n.children[0] === '点右上角「+」新建一个，或让任意会话的 AI 调用 shared_terminal_open。')[0] !== undefined);
    check('empty state has an icon, not an emoji glyph', findAll(stTree, (n) => n.type === 'svg' && n.props['aria-hidden'] === 'true').length >= 2
      && !/[\u{1F300}-\u{1FAFF}]/u.test(JSON.stringify(stTree)));
    const stNewBtn = findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '新建终端')[0];
    check('new terminal (+) button present', stNewBtn !== undefined);
    check('no sheet before + is pressed', findAll(stTree, (n) => n.props.role === 'dialog')[0] === undefined);
    stNewBtn.props.onClick(); stTree = stRender();
    const stSheet = findAll(stTree, (n) => n.props.role === 'dialog')[0];
    check('+ opens the new-terminal sheet', stSheet !== undefined);
    const stNameInput = findAll(stSheet, (n) => n.type === 'input' && n.props.placeholder === '名称')[0];
    check('sheet has the name field', stNameInput !== undefined);
    stNameInput.props.onChange({ target: { value: 'aicx-dev' } }); stTree = stRender();
    const stCreateBtn = findAll(stTree, (n) => n.type === 'button' && String(n.props.className).includes('dsh-tools-stBtnPri') && n.children[0] === '创建')[0];
    check('sheet has the primary Create button', stCreateBtn !== undefined);
    stCreateBtn.props.onClick(); await runEffects(); stTree = stRender(); await runEffects(); stTree = stRender();
    const stCreate = calls.find((c) => c.method === 'st.create');
    const stExpectedCwd = Object.values(fakeSessionsSnapshot.byId).find((row) => (row?.retainedBy?.mainView ?? 0) > 0)?.cwd;
    check('st.create carries the typed name and main-view cwd',
      stCreate?.payload?.name === 'aicx-dev' && stCreate?.payload?.cwd === stExpectedCwd,
      JSON.stringify(stCreate?.payload) + ` expected cwd=${stExpectedCwd}`);
    check('console opens for the new terminal', findAll(stTree, byClass('dsh-tools-stPre'))[0] !== undefined);
    const stRead = calls.find((c) => c.method === 'st.read' && c.payload?.id === 'T1' && c.payload?.sinceLine === undefined);
    check('console reads the transcript first', stRead !== undefined);
    const stRows = findAll(stTree, (n) => n.type === 'div' && n.props['data-n'] !== undefined);
    // The incremental poll re-reads a window before the cursor and replaces
    // rows from `from`: line 2 was rewritten in place, line 3 is new, line 0 kept.
    check('transcript rows reflect in-place rewrites from the incremental poll',
      stRows.map((r) => r.children[0]).join('|') === 'PS D:\\proj> |[AI 1a2b3c4d] pnpm dev|ready on http://localhost:3000 (updated)|compiled in 120ms',
      stRows.map((r) => r.children[0]).join('|'));
    const stWindowRead = calls.find((c) => c.method === 'st.read' && c.payload?.id === 'T1' && c.payload?.sinceLine === 0);
    check('incremental read re-reads a window before the cursor', stWindowRead !== undefined
      && calls.some((c) => c.method === 'st.read' && c.payload?.id === 'T1' && c.payload?.sinceLine !== undefined && c.payload.sinceLine < 3));
    check('AI-attributed row highlighted', stRows.filter((r) => byClass('dsh-tools-stAi')(r)).length === 1);
    // v0.12.0 find bar: Ctrl+F (or the search button) opens it; typing searches
    // the transcript Host-side from the first retained row; the current match is
    // marked in its row, the counter names it, and closing restores plain rows.
    const stFindBtn = findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '搜索')[0];
    check('search button present', stFindBtn !== undefined);
    check('find bar closed until asked for', findAll(stTree, byClass('dsh-tools-stFind'))[0] === undefined);
    findAll(stTree, (n) => byClass('dsh-tools-st')(n) && typeof n.props.onKeyDown === 'function')[0].props.onKeyDown({ key: 'f', ctrlKey: true, preventDefault() {} }); stTree = stRender();
    check('Ctrl+F opens the find bar', findAll(stTree, byClass('dsh-tools-stFind'))[0] !== undefined);
    const stFindInput = findAll(stTree, (n) => n.type === 'input' && n.props.placeholder === '在终端输出里搜索…')[0];
    check('find input present', stFindInput !== undefined);
    const stSearchBefore = calls.filter((c) => c.method === 'st.search').length;
    stFindInput.props.onChange({ target: { value: 'ready' } }); stTree = stRender(); await runEffects(); stTree = stRender(); await runEffects(); stTree = stRender();
    const stFind = calls.filter((c) => c.method === 'st.search').pop();
    check('typing searches the transcript from the first retained row',
      calls.filter((c) => c.method === 'st.search').length > stSearchBefore && stFind?.payload?.id === 'T1' && stFind.payload.query === 'ready'
      && stFind.payload.sinceLine === 0 && stFind.payload.matchCase === false && stFind.payload.regex === false,
      JSON.stringify(stFind?.payload));
    const stCur = findAll(stTree, byClass('dsh-tools-stHitCur'))[0];
    check('the current match is marked inside its row', stCur?.children?.[0] === 'ready'
      && findAll(stTree, (n) => n.props['data-n'] === 2)[0] !== undefined, JSON.stringify(stCur?.children));
    check('counter names the current match', findAll(stTree, byClass('dsh-tools-stFindCount'))[0]?.children?.[0] === '1 / 1');
    check('prev / next buttons present',
      findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '上一个匹配')[0] !== undefined
      && findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '下一个匹配')[0] !== undefined);
    findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '关闭搜索')[0].props.onClick(); stTree = stRender();
    check('closing the find bar restores plain rows', findAll(stTree, byClass('dsh-tools-stFind'))[0] === undefined
      && findAll(stTree, byClass('dsh-tools-stHitCur'))[0] === undefined);
    const stInput = findAll(stTree, (n) => n.type === 'input' && n.props.placeholder === '输入命令，回车发送到终端…')[0];
    stInput.props.onChange({ target: { value: 'git status' } }); stTree = stRender();
    const stInput2 = findAll(stTree, (n) => n.type === 'input' && n.props.placeholder === '输入命令，回车发送到终端…')[0];
    stInput2.props.onKeyDown({ key: 'Enter', preventDefault() {} }); await runEffects();
    const stSend = calls.find((c) => c.method === 'st.send');
    check('Enter sends the input as the user', stSend?.payload?.id === 'T1' && stSend.payload.input === 'git status' && stSend.payload.source === 'user',
      JSON.stringify(stSend?.payload));
    check('Ctrl+C button signals the terminal', findAll(stTree, (n) => n.type === 'button' && n.children[0] === 'Ctrl+C')[0] !== undefined);
    check('status badge shows a word, not only a color',
      findAll(stTree, (n) => n.props.role === 'status' && Array.isArray(n.children) && n.children.includes('运行中')).length === 1);
    const stMore = findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '更多操作')[0];
    check('overflow menu button present', stMore !== undefined);
    stMore.props.onClick(); stTree = stRender(); await runEffects();
    const stMenuLabels = findAll(stTree, (n) => n.props.role === 'menuitem').map((n) => n.children[1]);
    check('overflow menu lists the four actions', stMenuLabels.join('|') === '弹出窗口|复制输出|清屏视图|关闭', stMenuLabels.join('|'));
    check('destructive item is marked', findAll(stTree, (n) => n.props.role === 'menuitem' && String(n.props.className).includes('dsh-tools-stMenuDanger')).length === 1);
    const stClearItem = findAll(stTree, (n) => n.props.role === 'menuitem' && n.children[1] === '清屏视图')[0];
    stClearItem.props.onClick(); stTree = stRender();
    check('clear view empties the transcript', findAll(stTree, (n) => n.type === 'div' && n.props['data-n'] !== undefined).length === 0);
    const stMoreAgain = findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '更多操作')[0];
    stMoreAgain.props.onClick(); stTree = stRender(); await runEffects();
    check('menu listens for outside press', (documentListeners.mousedown ?? []).length >= 1);
    for (const fn of documentListeners.mousedown ?? []) fn({ target: null });
    stTree = stRender();
    check('outside press closes the menu', findAll(stTree, (n) => n.props.role === 'menuitem').length === 0);
    const stBack = findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '返回')[0];
    check('back button returns to the list', stBack !== undefined);
    stBack.props.onClick(); stTree = stRender();
    check('list shows the created terminal with cwd', findAll(stTree, (n) => n.children[0] === 'aicx-dev')[0] !== undefined
      && findAll(stTree, (n) => n.children[0] === stExpectedCwd)[0] !== undefined);
    // v0.12.0 all-terminal search from the list: one group per terminal with
    // the match marked; a result opens that terminal's console with its find
    // bar on the same query; back keeps the query, clear restores the list.
    const stSearchInput = findAll(stTree, (n) => n.type === 'input' && n.props.placeholder === '在所有终端里搜索…')[0];
    check('all-terminal search field present', stSearchInput !== undefined);
    stSearchInput.props.onChange({ target: { value: 'ready' } }); stTree = stRender(); await runEffects(); stTree = stRender(); await runEffects(); stTree = stRender();
    const stSearchAll = calls.filter((c) => c.method === 'st.search').pop();
    check('list search queries every terminal',
      stSearchAll?.payload?.query === 'ready' && stSearchAll.payload.id === undefined && stSearchAll.payload.maxMatches === 50,
      JSON.stringify(stSearchAll?.payload));
    const stHit = findAll(stTree, byClass('dsh-tools-stHit'))[0];
    check('results are grouped per terminal with the match marked',
      findAll(stTree, byClass('dsh-tools-stGroupItem')).length === 1 && stHit?.children?.[0] === 'ready'
      && findAll(stTree, (n) => n.children[0] === 'aicx-dev').length === 1,
      JSON.stringify(stHit?.children));
    const stResultLine = findAll(stTree, byClass('dsh-tools-stResultLine'))[0];
    check('result line present', stResultLine !== undefined);
    stResultLine.props.onClick(); stTree = stRender(); await runEffects(); stTree = stRender(); await runEffects(); stTree = stRender();
    check('a result opens the console with its find bar on the same query',
      findAll(stTree, byClass('dsh-tools-stPre'))[0] !== undefined
      && findAll(stTree, byClass('dsh-tools-stFind'))[0] !== undefined
      && findAll(stTree, (n) => n.type === 'input' && n.props.placeholder === '在终端输出里搜索…')[0]?.props.value === 'ready'
      && findAll(stTree, byClass('dsh-tools-stHitCur'))[0]?.children?.[0] === 'ready'
      && findAll(stTree, byClass('dsh-tools-stFindCount'))[0]?.children?.[0] === '1 / 1');
    findAll(stTree, (n) => n.type === 'button' && n.props['aria-label'] === '返回')[0].props.onClick(); stTree = stRender();
    const stSearchClear = findAll(stTree, byClass('dsh-tools-stSearchClear'))[0];
    check('back returns to the results with the query kept', findAll(stTree, byClass('dsh-tools-stResultLine'))[0] !== undefined && stSearchClear !== undefined);
    stSearchClear.props.onClick(); stTree = stRender();
    check('clearing the search shows the terminal list again', findAll(stTree, byClass('dsh-tools-stResultLine'))[0] === undefined
      && findAll(stTree, (n) => n.children[0] === 'aicx-dev').length === 1);
  }

  // 10) dispose unregisters the type
  dispose();
  check('type disposed on unload', fakeTabs.disposed[0]?.gone === true);
  check('shared terminal type disposed on unload', fakeTabs.disposed.find((h) => h.def?.id === 'dsh-tools-st')?.gone === true);
  check('late cleanup of the old instance leaves the newer history instance alive', typeof sandbox.window.__dshToolsHistoryNav === 'function');

  console.log(process.exitCode === 1 ? 'CLIENT RENDER TEST FAILED' : 'CLIENT RENDER TEST PASS');
})().catch((error) => { console.error('FAIL exception:', error); process.exit(1); });

// Run effects for a freshly materialized panel tree (same walker as runEffects
// but scoped to this render's effects collection).
async function runEffectsPanel() {
  const fns = [];
  for (const inst of react.instances.values()) {
    for (const slot of inst.slots.values()) if (slot.kind === 'effect' && slot.value?.fn) fns.push(slot.value.fn);
  }
  for (const fn of fns) { try { fn(); } catch { /* effect error surfaces on settle */ } }
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}
