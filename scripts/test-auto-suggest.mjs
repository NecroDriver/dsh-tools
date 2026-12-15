// dsh-tools — auto suggested reply (v0.9.0) unit test.
// Drives apply() with a stub ctx (fake llm + agentDefaultModel, captured
// session/event listener), then feeds a synthetic Session log through the
// listener and checks `suggest.auto` through the registered webServer route:
// drafting from the LOGGED assistant text, per-turn caching, abort/subagent
// filtering, DOM-scrape fallback and the settings kill switch.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.DSH_TOOLS_HOME = mkdtempSync(join(tmpdir(), 'dsh-tools-autosuggest-'));
const { apply, onSessionEvent, lastAssistantTextOfTurn, assistantTextOf } = await import('../index.js');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// --- fake LLM: counts streams, returns a fixed two-chunk reply -------------
let streamCalls = 0;
let lastSystem = '';
let lastMaxTokens = 0;
const fakeLlm = {
  async prepareCall(config, signal) {
    lastMaxTokens = config?.maxTokens ?? 0;
    return {
      config: { provider: config.provider, model: config.model },
      async *stream(options) {
        streamCalls += 1;
        lastSystem = String(options?.system ?? '');
        yield { type: 'text-delta', text: '好的，' };
        yield { type: 'text-delta', text: '我来看一下这个分支规则。' };
      },
    };
  },
};
const fakeSelector = { currentSelection: () => ({ provider: 'fake', model: 'fake-1' }) };

let route = null;
let sessionListener = null;
const ctx = {
  logger: { info: () => {}, warn: () => {}, error: () => {} },
  inject(names, cb) {
    const scope = { llm: fakeLlm, agentDefaultModel: fakeSelector };
    cb(scope);
    return { names, disposed: false, dispose() { this.disposed = true; } };
  },
  on(name, cb) {
    if (name === 'session/event') sessionListener = cb;
    return () => { if (sessionListener === cb) sessionListener = null; };
  },
  effect(fn) { return fn(); },
  webServer: { register(def) { route = def; return () => { route = null; }; } },
  connection: { fetch: { register() { return () => {}; } } },
};

const cleanup = apply(ctx);
check('apply subscribes to session/event', typeof sessionListener === 'function');
check('apply still returns a cleanup function', typeof cleanup === 'function');

// --- synthetic Session log ---------------------------------------------------
// seq 0 turn/start(1) · 1 user/message · 2 assistant/message("先看代码。") ·
// 3 tool/result · 4 assistant/message("问题在 X。") · 5 turn/end(completed)
const textMessage = (turn, text) => ({
  role: 'assistant', id: `m-${turn}-${text.length}`,
  content: [{ type: 'text', text }], source: { kind: 'model' },
});
const log = [
  { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
  { type: 'user/message', seq: 1, time: 2, data: { role: 'user', content: [{ type: 'text', text: 'hi' }] } },
  { type: 'assistant/message', seq: 2, time: 3, data: { turn: 1, step: 1, message: textMessage(1, '先看代码。'), stream: false } },
  { type: 'tool/result', seq: 3, time: 4, data: { turn: 1, callId: 'c1', output: '...' } },
  { type: 'assistant/message', seq: 4, time: 5, data: { turn: 1, step: 2, message: textMessage(1, '问题在 X。'), stream: false } },
  { type: 'turn/end', seq: 5, time: 6, data: { turn: 1, reason: { kind: 'completed' } } },
];
const makeSession = (id, origin) => ({
  header: { id, ...(origin ? { origin } : {}) },
  id,
  eventAt: (seq) => log[seq],
  snapshotEvents: () => log,
  get seq() { return log.length; },
});

check('assistantTextOf joins text blocks', assistantTextOf({ content: [{ type: 'text', text: 'a' }, { type: 'tool-call' }, { type: 'text', text: 'b' }] }) === 'a\nb');
const session = makeSession('s-1');
check('lastAssistantTextOfTurn returns the LAST assistant text of the turn',
  lastAssistantTextOfTurn(session, 1, 5) === '问题在 X。');
check('lastAssistantTextOfTurn returns "" for an unknown turn', lastAssistantTextOfTurn(session, 2, 5) === '');
check('lastAssistantTextOfTurn tolerates a null session', lastAssistantTextOfTurn(null, 1, 5) === '');
// snapshotEvents-only Session (no eventAt)
const { eventAt, ...plainSession } = makeSession('s-plain');
check('lastAssistantTextOfTurn falls back to snapshotEvents()', lastAssistantTextOfTurn(plainSession, 1, undefined) === '问题在 X。');

// --- RPC plumbing through the registered route ------------------------------
function nodeRequest({ body = '' } = {}) {
  return { method: 'POST', headers: { host: '127.0.0.1:14489', 'content-type': 'application/json', origin: 'http://127.0.0.1:14489', 'sec-fetch-site': 'same-origin' }, async *[Symbol.asyncIterator]() { if (body !== '') yield Buffer.from(body, 'utf8'); } };
}
const post = async (method, payload) => {
  let resolveFinished;
  const finished = new Promise((resolve) => { resolveFinished = resolve; });
  const res = {
    status: 0, payload: null,
    writeHead(status) { this.status = status; },
    end(payload) { this.payload = payload; resolveFinished(this); },
  };
  route.handler(nodeRequest({ body: JSON.stringify({ type: 'client-request', rpcId: 'r1', method: 'dsh-tools', payload: { method, payload } }) }), res);
  const out = await finished;
  return { status: out.status, body: JSON.parse(String(out.payload)) };
};

// 1) no completed turn yet + no fallback text → empty-context
let r = await post('suggest.auto', { sessionId: 's-1', lang: 'zh' });
check('before any turn/end: empty-context failure envelope', r.status === 200 && r.body?.result?.ok === false && r.body.result.error.code === 'empty-context', JSON.stringify(r.body?.result?.error));

// 2) aborted turn is ignored
onSessionEvent(session, { type: 'turn/end', seq: 5, time: 6, data: { turn: 1, reason: { kind: 'aborted', reason: 'user' } } });
r = await post('suggest.auto', { sessionId: 's-1', lang: 'zh' });
check('aborted turn is ignored', r.body?.result?.ok === false);

// 3) subagent sessions are ignored
onSessionEvent(makeSession('s-sub', 'subagent'), log[5]);
r = await post('suggest.auto', { sessionId: 's-sub', lang: 'zh' });
check('subagent session is ignored', r.body?.result?.ok === false);

// 4) completed turn → draft from the LOGGED text, cached per turn
onSessionEvent(session, log[5]);
const before = streamCalls;
r = await post('suggest.auto', { sessionId: 's-1', lang: 'zh' });
check('completed turn → ok with the drafted text', r.body?.result?.ok === true && r.body.result.value.draft === '好的，我来看一下这个分支规则。', JSON.stringify(r.body?.result));
check('suggest prompt forbids restating the previous reply', lastSystem.includes('绝不复述上一轮回复') && lastSystem.includes('不要分点、编号列表'));
check('suggest output is capped for a short one-sentence draft', lastMaxTokens === 128, `maxTokens=${lastMaxTokens}`);
check('draft carries the turn-end seq', r.body?.result?.value?.seq === 5);
r = await post('suggest.auto', { sessionId: 's-1', lang: 'zh' });
check('second ask for the same turn is served from cache (no extra stream)', r.body?.result?.ok === true && streamCalls === before + 1, `streams=${streamCalls - before}`);

// 5) bad payload
r = await post('suggest.auto', { lang: 'zh' });
check('missing sessionId → bad-request', r.body?.result?.ok === false && r.body.result.error.code === 'bad-request');

// 6) DOM-scrape fallback when the Host has no logged turn for that Session
const beforeFallback = streamCalls;
r = await post('suggest.auto', { sessionId: 's-other', lang: 'en', lastReply: 'Fallback reply text.' });
check('unknown Session falls back to the client-provided lastReply', r.body?.result?.ok === true && r.body.result.value.lang === 'en' && streamCalls === beforeFallback + 1);

// 7) settings kill switch
r = await post('settings.set', { features: { autoSuggest: false } });
check('settings.set accepts the autoSuggest flag', r.body?.result?.ok === true && r.body.result.value.settings.features.autoSuggest === false);
r = await post('suggest.auto', { sessionId: 's-1', lang: 'zh' });
check('autoSuggest=false → disabled failure', r.body?.result?.ok === false && r.body.result.error.code === 'disabled');
await post('settings.set', { features: { autoSuggest: true } });
r = await post('suggest.auto', { sessionId: 's-1', lang: 'zh' });
check('re-enabled → cached draft again', r.body?.result?.ok === true);

// 8) teardown unsubscribes and clears caches
cleanup();
check('cleanup unsubscribes session/event', sessionListener === null);

try { rmSync(process.env.DSH_TOOLS_HOME, { recursive: true, force: true }); } catch { /* leave tmp dir */ }
const failed = results.filter((entry) => !entry.ok);
console.log(failed.length === 0 ? 'ALL CHECKS PASSED' : `${failed.length} CHECK(S) FAILED`);
process.exit(failed.length === 0 ? 0 : 1);
