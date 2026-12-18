// dsh-tools — shared terminal host-side test.
// Drives the st.* RPC methods through the registered webServer route against a
// fake `subprocess` service (PassThrough-backed PTY), checking: create/list,
// the line-model VT interpreter (\r redraws, CSI colours, OSC titles, erase
// line), line-addressed reads, AI sends (attribution marker, Enter, settle /
// until), transcript search (literal, guarded regex worker, context blocks,
// every-terminal search), signals, resize, the terminal cap, exit bookkeeping,
// close, and the shared_terminal_* tool definitions on a fake tools service.
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

process.env.DSH_TOOLS_HOME = mkdtempSync(join(tmpdir(), 'dsh-tools-st-home-'));
process.env.DSH_TOOLS_ST_REGEX_TIMEOUT_MS = '250';
globalThis.__dshToolsSharedTerminals__ = undefined;
const { apply } = await import('../index.js');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

class FakePty {
  constructor(spec) {
    this.spec = spec;
    this.output = new PassThrough();
    this.pid = 4242;
    this.writes = [];
    this.signals = [];
    this.resizes = [];
    this.terminated = false;
    this.done = new Promise((resolve) => { this.resolve = resolve; });
  }
  async write(data) { this.writes.push(data); }
  async resize(cols, rows) { this.resizes.push([cols, rows]); }
  async signalForeground(signal) { this.signals.push(signal); return 0; }
  async terminate() { this.terminated = true; this.output.end(); this.resolve({ exitCode: null, signal: 'SIGTERM' }); }
  emit(text) { this.output.write(Buffer.from(text, 'utf8')); }
  exit(code) { this.output.end(); this.resolve({ exitCode: code, signal: null }); }
}
const ptys = [];
const fakeSubprocess = { async spawnTerminal(spec) { const pty = new FakePty(spec); ptys.push(pty); return pty; } };

let route = null;
const fibers = [];
const warns = [];
const ctx = {
  logger: { info: () => {}, warn: (line) => { warns.push(line); }, error: () => {} },
  inject(names, cb) {
    const fiber = { names, cb, disposed: false, dispose() { this.disposed = true; } };
    fibers.push(fiber);
    return fiber;
  },
  webServer: { register(def) { route = def; return () => { route = null; }; } },
  connection: { fetch: { register() { return () => {}; } } },
};
const teardown = apply(ctx);
const subprocessFiber = fibers.find((fiber) => fiber.names.includes('subprocess'));
subprocessFiber.cb({ subprocess: fakeSubprocess });
const toolsFiber = fibers.find((fiber) => fiber.names.includes('tools'));
const registered = [];
const sections = [];
toolsFiber.cb({
  tools: { register(definition) { registered.push(definition); return () => {}; } },
  systemPrompt: { section(def) { sections.push(def); } },
});
const skillsFiber = fibers.find((fiber) => fiber.names.includes('skills'));
const skillDefs = [];
skillsFiber.cb({ skills: { register(definition) { skillDefs.push(definition); return () => {}; } } });
await new Promise((resolve) => { setTimeout(resolve, 60); });
check('skill fiber registered the shared-terminal skill', skillDefs.length === 1 && skillDefs[0].name === 'shared-terminal' && skillDefs[0].source === 'runtime');
check('skill has description/whenToUse/workflow content', typeof skillDefs[0]?.description === 'string' && skillDefs[0].description.length > 20 && typeof skillDefs[0]?.whenToUse === 'string' && /shared_terminal_send/.test(skillDefs[0]?.content ?? '') && /shared_terminal_list/.test(skillDefs[0]?.content ?? '') && /shared_terminal_search/.test(skillDefs[0]?.content ?? ''), JSON.stringify(Object.keys(skillDefs[0] ?? {})));
check('skill resourceBase points at the SKILL.md directory', skillDefs[0]?.resourceBase?.kind === 'directory' && existsSync(join(skillDefs[0].resourceBase.path, 'SKILL.md')), skillDefs[0]?.resourceBase?.path);
check('tool output schemas declare additionalProperties on every object node', registered.every((definition) => JSON.stringify(definition.output.schema).includes('"additionalProperties"')), registered.map((definition) => definition.name).join(','));

const nodeRequest = (body) => ({
  method: 'POST',
  headers: { host: '127.0.0.1:14489', 'content-type': 'application/json' },
  async *[Symbol.asyncIterator]() { if (body !== '') yield Buffer.from(body, 'utf8'); },
});
const post = async (method, payload) => {
  let resolveFinished;
  const finished = new Promise((resolve) => { resolveFinished = resolve; });
  const res = { status: 0, payload: null, writeHead(status) { this.status = status; }, end(text) { this.payload = text; resolveFinished(this); } };
  route.handler(nodeRequest(JSON.stringify({ type: 'client-request', rpcId: `r${Math.random()}`, method: 'dsh-tools', payload: { method, payload } })), res);
  const done = await finished;
  return JSON.parse(done.payload).result;
};
const tick = (ms = 20) => new Promise((resolve) => { setTimeout(resolve, ms); });
{
  const r = await post('dev.tools', {});
  check('dev.tools reports ready tools + ready skill', r.ok && r.value.state === 'ready' && r.value.names.length === 8 && r.value.skill?.state === 'ready', JSON.stringify(r.value).slice(0, 200));
}

// --- create / list ---
let r = await post('st.list', {});
check('list starts empty', r.ok && r.value.terminals.length === 0 && r.value.available === true);
r = await post('st.create', { name: '  aicx-dev  ' });
check('create T1 keeps a trimmed name', r.ok && r.value.terminal.id === 'T1' && r.value.terminal.name === 'aicx-dev', JSON.stringify(r));
check('spawn spec: pty shell + ELECTRON_RUN_AS_NODE tombstone', ptys[0].spec.argv[0].toLowerCase().endsWith('.exe') && ptys[0].spec.env.ELECTRON_RUN_AS_NODE === undefined && ptys[0].spec.env.PAGER === 'cat' && ptys[0].spec.cols === 200 && ptys[0].spec.rows === 40, JSON.stringify(ptys[0].spec.argv));
check('spawn spec: PowerShell starts with the UTF-8 console setup (-NoExit -Command [Console]::OutputEncoding/InputEncoding)', ptys[0].spec.argv.includes('-NoExit') && /\[Console\]::OutputEncoding=/.test(ptys[0].spec.argv.at(-1)) && /\[Console\]::InputEncoding=/.test(ptys[0].spec.argv.at(-1)), JSON.stringify(ptys[0].spec.argv.slice(1)));
r = await post('st.create', { name: 'ok', cwd: 'relative/nope' });
check('relative cwd falls back to home', r.ok && r.value.terminal.id === 'T2' && r.value.terminal.cwd.length > 2 && /^[a-zA-Z]:[\\/]/.test(r.value.terminal.cwd), r.value?.terminal?.cwd);
r = await post('st.create', { id: 'T1' });
check('third terminal is T3', r.ok && r.value.terminal.id === 'T3');
await post('st.close', { id: 'T3' });
await post('st.close', { id: 'T2' });

// --- VT interpreter ---
const pty = ptys[0];
pty.emit('PS D:\\proj> \x1b[32mgit pull\x1b[0m\r\n');
await tick();
pty.emit('Remote: counting\r[=====   ]  50%\r[==========] 100%\n');
await tick();
r = await post('st.read', { id: 'T1' });
check('\\r redraw keeps only the final progress frame', r.value.lines.includes('[==========] 100%') && !r.value.lines.join('\n').includes('50%'), JSON.stringify(r.value.lines));
pty.emit('\x1b[1A\x1b[2Krepainted line\n\x1b]0;aicx @ D:\\proj\x07');
pty.emit('tab\there\nwide 中文 width\n');
await tick();
r = await post('st.read', { id: 'T1' });
const text = r.value.lines.join('\n');
check('read returns every line with toLine', r.ok && r.value.from === 0 && r.value.toLine === r.value.lines.length && r.value.truncated === false, JSON.stringify({ from: r.value.from, toLine: r.value.toLine, n: r.value.lines.length, truncated: r.value.truncated, start: r.value.terminal.startLine }));
check('CSI colour codes are stripped', text.includes('git pull') && !text.includes('\x1b') && !text.includes('[32m'));
check('cursor-up + erase-line repaints in place', text.includes('repainted line') && !text.includes('Remote: counting') && !text.includes('100%'), JSON.stringify(r.value.lines));
check('OSC title captured', r.value.terminal.title === 'aicx @ D:\\proj', r.value.terminal.title);
check('tabs expand to the next 8-column stop, CJK counted as two cells', text.includes('tab     here') && text.includes('wide 中文 width'), JSON.stringify(r.value.lines));
r = await post('st.read', { id: 'T1', lines: 2 });
check('lines=N returns the newest N lines', r.value.lines.length === 2 && r.value.from === r.value.terminal.endLine - 2);
const since = r.value.from;
r = await post('st.read', { id: 'T1', sinceLine: since });
check('sinceLine returns only newer lines', r.value.from === since && r.value.lines.length === 2);

// --- search (T1 lines: 0 'PS D:\proj> git pull', 1 'repainted line', 2 'tab     here', 3 'wide 中文 width') ---
const cols = (value) => JSON.stringify(value.results[0].matches.map((match) => [match.line, match.col, match.length]));
r = await post('st.search', { id: 'T1', query: 'WIDE' });
check('literal search is case-insensitive and reports line/col/length/text', r.ok && r.value.total === 1 && r.value.results.length === 1 && r.value.results[0].id === 'T1' && cols(r.value) === '[[3,0,4]]' && r.value.results[0].matches[0].text === 'wide 中文 width' && r.value.results[0].truncated === false, JSON.stringify(r.value));
r = await post('st.search', { id: 'T1', query: 'E', matchCase: true });
check('matchCase finds nothing for the wrong case', r.ok && r.value.total === 0 && r.value.results[0].matches.length === 0 && r.value.results[0].blocks.length === 0);
r = await post('st.search', { id: 'T1', query: 'E' });
check('every occurrence per line is found, in transcript order', r.ok && r.value.total === 6 && cols(r.value) === '[[1,1,1],[1,7,1],[1,13,1],[2,9,1],[2,11,1],[3,3,1]]', cols(r.value));
r = await post('st.search', { id: 'T1', query: 'E', maxMatches: 2 });
check('maxMatches keeps the newest matches and flags truncation', r.ok && r.value.total === 2 && r.value.results[0].truncated === true && cols(r.value) === '[[2,11,1],[3,3,1]]', JSON.stringify(r.value));
r = await post('st.search', { id: 'T1', query: 'here', context: 1 });
check('context returns a block of lines around the match', r.ok && r.value.results[0].blocks.length === 1 && r.value.results[0].blocks[0].fromLine === 1 && r.value.results[0].blocks[0].toLine === 4 && r.value.results[0].blocks[0].lines.length === 3, JSON.stringify(r.value.results[0].blocks));
r = await post('st.search', { id: 'T1', query: 'pull', context: 20 });
check('context never reaches before fromLine / past the transcript end', r.ok && r.value.results[0].blocks[0].fromLine === 0 && r.value.results[0].blocks[0].toLine === r.value.results[0].toLine, JSON.stringify(r.value.results[0].blocks));
r = await post('st.search', { id: 'T1', query: 'repaint', sinceLine: 3 });
check('sinceLine excludes older lines', r.ok && r.value.total === 0 && r.value.results[0].fromLine === 3);
r = await post('st.search', { id: 'T1', query: 'h(e)r', regex: true });
check('regex search returns match positions', r.ok && r.value.total === 1 && cols(r.value) === '[[2,8,3]]');
r = await post('st.search', { id: 'T1', query: '^', regex: true });
check('zero-length regex matches are skipped without hanging', r.ok && r.value.total === 0);
r = await post('st.search', { id: 'T1', query: '.*', regex: true, maxMatches: 3 });
check('a greedy dot-star yields no zero-length spam (one whole-line match per line, newest kept)', r.ok && r.value.total === 3 && cols(r.value) === '[[1,0,14],[2,0,12],[3,0,13]]', cols(r.value));
r = await post('st.search', { id: 'T1', query: '(', regex: true });
check('invalid regex → st-bad-query', r.ok === false && r.error.code === 'st-bad-query', JSON.stringify(r));
r = await post('st.search', { id: 'T1', query: '' });
check('empty query rejected', r.ok === false && r.error.code === 'st-bad-query');
r = await post('st.search', { id: 'T1', query: 'x'.repeat(201) });
check('over-long query rejected', r.ok === false && r.error.code === 'st-bad-query');
r = await post('st.search', { id: 'nope', query: 'x' });
check('search on an unknown id lists the known ids', r.ok === false && r.error.code === 'st-not-found' && r.error.details.known.includes('T1'));
pty.emit('a'.repeat(48) + '! no match here\r\n');
await tick();
{
  const t0 = Date.now();
  const slow = post('st.search', { id: 'T1', query: '(a+)+$', regex: true });
  await tick(20);
  const quick = await post('st.search', { id: 'T1', query: 'no match' });
  const slowResult = await slow;
  const elapsed = Date.now() - t0;
  check('a catastrophic regex is abandoned in the worker while the Host keeps answering', quick.ok && quick.value.total === 1 && slowResult.ok === false && slowResult.error.code === 'st-search-failed' && elapsed < 2000, JSON.stringify({ elapsed, slow: slowResult.error }));
}
r = await post('st.search', { query: 'here' });
check('omitting id searches every terminal', r.ok && r.value.results.length === 1 && r.value.results[0].id === 'T1' && r.value.results[0].name === 'aicx-dev' && r.value.results[0].state === 'running', JSON.stringify(r.value).slice(0, 300));

// --- PSReadLine (Windows PowerShell) redraws the input line with CUP on every keystroke: replay of a raw capture ---
await post('st.create', { name: 'replay' });
const freshId = 'T4';
const fresh = ptys[ptys.length - 1];
fresh.emit('\x1b[1t\x1b[c\x1b[?1004h\x1b[?9001hPS C:\\Users\\11934> \x1b[?25l\x1b[1;20H\x1b[93mn\x1b[39;49m\x1b[0m\x1b[1;21H\x1b[?25h\x1b[?25l\x1b[1;20H\x1b[93mno\x1b[39;49m\x1b[0m\x1b[1;22H\x1b[?25h\x1b[1;27H\x1b[1;27H\r\n\x1b[0m\x1b[0mv26.13.1\r\n\x1b]0;powershell.exe\x1b\\PS C:\\Users\\11934> \x1b[3;18H\x1b[91m> \x1b[0m\x1b[3;20H\x1b[93mWrite-Output\x1b[39;49m \x1b[36m"\x1b[39;49m\x1b[0m\x1b[3;45H\x1b[3;45H\r\n\x1b[0m\x1b[0mhello 中文\r\nPS C:\\Users\\11934> ');
await tick();
r = await post('st.read', { id: freshId });
check('CUP redraw lands on the prompt line (no doubled echo)', r.ok && r.value.lines.join('\n') === 'PS C:\\Users\\11934> no\nv26.13.1\nPS C:\\Users\\11934> Write-Output "\nhello 中文\nPS C:\\Users\\11934> ' && r.value.terminal.title === 'powershell.exe', JSON.stringify({ lines: r.value.lines, title: r.value.terminal.title, ok: r.ok }));
r = await post('st.send', { id: freshId, input: 'git status', source: 'ai', label: 'feedbeef', waitMs: 100 });
const after = await post('st.read', { id: freshId });
await post('st.close', { id: freshId });
check('AI marker is spliced above the prompt line and captured', r.value.text.includes('[AI feedbeef] git status') && after.value.lines.slice(4).join('\n') === '[AI feedbeef] git status\nPS C:\\Users\\11934> ' && r.value.fromLine === 4, JSON.stringify({ text: r.value.text, lines: after.value.lines.slice(4), fromLine: r.value.fromLine }));
// prompt-aware settle: the shell redraws the typed command in place, prints the
// result, then the SAME prompt again → the send returns promptly with promptSeen.
{
  const created = await post('st.create', { name: 'prompt-settle' });
  const id = created.value.terminal.id;
  const p = ptys[ptys.length - 1];
  p.emit('\x1b[1t\x1b[c\x1b[?1004h\x1b[?9001hPS C:\\Users\\11934> ');
  await tick();
  let sending = post('st.send', { id, input: 'node -v', source: 'user', waitMs: 3000 });
  await tick(150);
  p.emit('\x1b[1;20H\x1b[93mn\x1b[39;49m\x1b[0m\x1b[1;21H\x1b[?25h\x1b[1;22H\x1b[93mo\x1b[39;49m\x1b[0m\x1b[1;23H');
  await tick(150);
  p.emit('\x1b[1;27H\x1b[1;27H \r\n\x1b[0m\x1b[0m v26.13.1 \r\n');
  await tick(100);
  p.emit('\x1b]0;powershell.exe\x1b\\PS C:\\Users\\11934> ');
  const t0 = Date.now();
  r = await sending;
  const elapsed = Date.now() - t0;
  const lines = r.value.text.split('\n');
  check('send returns when the prompt is back (promptSeen), well before waitMs', r.ok && r.value.promptSeen === true && r.value.timedOut === false && elapsed < 2000 && lines.some((line) => line.includes('v26.13.1')) && lines.at(-1) === 'PS C:\\Users\\11934> ', JSON.stringify({ elapsed, promptSeen: r.value.promptSeen, timedOut: r.value.timedOut, lines }));
  sending = post('st.send', { id, input: 'sleep', source: 'user', waitMs: 300 });
  r = await sending;
  check('prompt known but nothing printed → waits for the budget and reports timedOut', r.ok && r.value.promptSeen === false && r.value.timedOut === true);
  await post('st.close', { id });
}

// --- send: attribution marker, Enter, settle ---
r = await post('st.send', { id: 'T1', input: 'pnpm dev', source: 'ai', label: '1a2b3c4d-xxxx' });
check('AI send writes input + Enter and reports new output', r.ok && pty.writes.includes('pnpm dev\r') && r.value.text.includes('[AI 1a2b3c4d-xxxx] pnpm dev') && r.value.toLine > r.value.fromLine, JSON.stringify(r.value));
check('send settles as not timed out', r.value.timedOut === false && r.value.matched === false);
const before = r.value.toLine;
pty.emit('echo after\r\n');
await tick(30);
let sending = post('st.send', { id: 'T1', input: 'echo hi', source: 'ai', label: 'sess', until: 'LOCAL:' });
await tick(30);
pty.emit('Local: http://localhost:3000\r\n');
r = await sending;
check('until matches case-insensitively on output after input', r.ok && r.value.matched === true && r.value.text.includes('localhost:3000') && r.value.fromLine >= before, JSON.stringify(r.value));
r = await post('st.send', { id: 'T1', input: 'no newline', enter: false });
check('enter:false sends raw input', r.ok && pty.writes[pty.writes.length - 1] === 'no newline');
r = await post('st.send', { id: 'T1', input: '' });
check('empty input rejected', r.ok === false && r.error.code === 'bad-request');

// --- wait / signal / resize ---
let waited = post('st.wait', { id: 'T1', until: 'READY', waitMs: 2000 });
await tick(30);
pty.emit('build ok\r\nREADY\r\n');
r = await waited;
check('wait resolves when the pattern appears', r.ok && r.value.matched === true && r.value.text.includes('READY'));
r = await post('st.wait', { id: 'T1', until: 'never-appears', waitMs: 120 });
check('wait times out without the pattern', r.ok && r.value.matched === false && r.value.timedOut === true);
r = await post('st.signal', { id: 'T1' });
check('default signal is SIGINT', r.ok && pty.signals[0] === 'SIGINT');
r = await post('st.signal', { id: 'T1', signal: 'SIGTERM' });
check('explicit signal forwarded', r.ok && pty.signals[1] === 'SIGTERM');
r = await post('st.signal', { id: 'T1', signal: 'SIGLOL' });
check('unknown signal rejected', r.ok === false && r.error.code === 'bad-request');
r = await post('st.resize', { id: 'T1', cols: 120, rows: 30 });
check('resize forwarded and clamped', r.ok && pty.resizes[0][0] === 120 && pty.resizes[0][1] === 30);

// --- cap, exit, close ---
const cap = [];
for (let i = 0; i < 7; i++) cap.push((await post('st.create', {})).value.terminal.id);
r = await post('st.create', {});
check('ninth terminal hits the cap', r.ok === false && r.error.code === 'st-limit' && r.error.details.max === 8, JSON.stringify(r));
for (const id of cap) await post('st.close', { id });
pty.emit('bye');
pty.exit(3);
await tick(10);
r = await post('st.list', {});
check('exit is recorded with the exit code', r.value.terminals.length === 1 && r.value.terminals[0].state === 'exited' && r.value.terminals[0].exitCode === 3, JSON.stringify(r.value.terminals[0]));
r = await post('st.send', { id: 'T1', input: 'late' });
check('send to an exited terminal fails clearly', r.ok === false && r.error.code === 'st-exited');
r = await post('st.read', { id: 'T1' });
check('exited terminal transcript still readable (partial last line kept)', r.ok && r.value.lines.includes('bye'));
r = await post('st.close', { id: 'T1' });
check('close drops the terminal', r.ok && (await post('st.list', {})).value.terminals.length === 0);
r = await post('st.read', { id: 'T1' });
check('unknown id lists the known ids', r.ok === false && r.error.code === 'st-not-found' && Array.isArray(r.error.details.known));
r = await post('st.rename', { id: 'T1', name: 'x' });
check('rename needs a terminal', r.ok === false);

// --- tool definitions on the fake tools service ---
const names = registered.map((definition) => definition.name).sort();
check('eight shared_terminal_* tools registered', names.join(',') === 'shared_terminal_close,shared_terminal_list,shared_terminal_open,shared_terminal_read,shared_terminal_search,shared_terminal_send,shared_terminal_signal,shared_terminal_wait', names.join(','));
check('system prompt guidance registered', sections.some((section) => section.name === 'tool:shared-terminal' && section.text.includes('shared_terminal_send') && section.text.includes('shared_terminal_search')));
check('plain-Node fallback defineTool logged a warning', warns.some((line) => line.includes('plain tool definitions')));
const open = registered.find((definition) => definition.name === 'shared_terminal_open');
const opened = await open.execute({ name: 'tool-made' }, { agent: { id: 'session-abcdef12-remainder' } });
check('shared_terminal_open returns the terminal and a hint', opened.terminal.id === 'T13' && opened.terminal.name === 'tool-made' && opened.hint.includes('"T13"'), JSON.stringify(opened));
const send = registered.find((definition) => definition.name === 'shared_terminal_send');
const sent = await send.execute({ id: 'T13', input: 'dir', waitMs: 300 }, { agent: { id: 'session-abcdef12-remainder' } });
check('shared_terminal_send marks the session (8 chars)', sent.text.includes('[AI abcdef12] dir') && ptys[ptys.length - 1].writes[0] === 'dir\r', JSON.stringify(sent));
let threw = null;
try { await registered.find((definition) => definition.name === 'shared_terminal_read').execute({ id: 'nope' }); } catch (error) { threw = error; }
check('tool errors carry the rpc code', threw !== null && threw.code === 'st-not-found');
const search = registered.find((definition) => definition.name === 'shared_terminal_search');
const found = await search.execute({ id: 'T13', query: 'dir', context: 1 });
check('shared_terminal_search returns results with matches and context blocks', search.isConcurrencySafe() === true && found.query === 'dir' && found.results.length === 1 && found.results[0].id === 'T13' && found.results[0].matches.length === 1 && found.results[0].matches[0].text.includes('dir') && found.results[0].blocks[0].lines.some((line) => line.includes('dir')), JSON.stringify(found).slice(0, 400));
const foundAll = await search.execute({ query: 'dir' });
check('shared_terminal_search without id searches every terminal', foundAll.results.length === 1 && foundAll.total === 1);
threw = null;
try { await search.execute({ id: 'T13', query: '[', regex: true }); } catch (error) { threw = error; }
check('search tool errors carry the rpc code', threw !== null && threw.code === 'st-bad-query');
const rendered = registered.find((definition) => definition.name === 'shared_terminal_list').output.render({}, { terminals: [] });
check('tool render is a text part', Array.isArray(rendered) && rendered[0].type === 'text');

teardown();
check('teardown leaves shared terminals alive', globalThis.__dshToolsSharedTerminals__.terminals.has('T13') && ptys[ptys.length - 1].terminated === false);

// --- output schema conformance (v0.12.2 regression) ---
// The registry validates each tool result against the declared output schema
// and rejects it with "invalid output: missing required property …" — which is
// what happened to read/send/wait when `textCol` was required in their shared
// schema. Walk every object/array node the way that check does: a property
// marked `required: true` must be present, and present values must match
// their declared type. Runs after the liveness check because the close probe
// terminates one fake pty.
const typeOk = (type, value) => (type === 'json' ? true
  : type === 'string' ? typeof value === 'string'
    : type === 'integer' ? Number.isInteger(value)
      : type === 'number' ? typeof value === 'number'
        : type === 'boolean' ? typeof value === 'boolean'
          : type === 'array' ? Array.isArray(value)
            : type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value) : true);
const schemaViolations = (schema, value, path = 'value', out = []) => {
  if (schema?.type === 'object' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, prop] of Object.entries(schema.properties ?? {})) {
      const here = `${path}.${key}`;
      if (value[key] === undefined) {
        if (prop.required === true) out.push(`missing required property ${here}`);
        continue;
      }
      if (value[key] === null) continue;
      if (!typeOk(prop.type, value[key])) out.push(`wrong type at ${here} (${prop.type})`);
      schemaViolations(prop, value[key], here, out);
    }
  } else if (schema?.type === 'array' && Array.isArray(value)) {
    value.forEach((item, index) => schemaViolations(schema.items ?? {}, item, `${path}[${index}]`, out));
  }
  return out;
};
const tool = (name) => registered.find((definition) => definition.name === name);
const readOut = await tool('shared_terminal_read').execute({ id: 'T13' });
const waitOut = await tool('shared_terminal_wait').execute({ id: 'T13', until: 'never-appears-xyz', waitMs: 200 });
const listOut = await tool('shared_terminal_list').execute({});
const signalOut = await tool('shared_terminal_signal').execute({ id: 'T13', signal: 'SIGINT' });
let closedOut = null;
try {
  const extra = await open.execute({ name: 'tool-closed' });
  closedOut = { definition: tool('shared_terminal_close'), value: await tool('shared_terminal_close').execute({ id: extra.terminal.id }) };
} catch { /* at the terminal cap: close is validated by the other shapes */ }
const violations = [
  ...schemaViolations(tool('shared_terminal_open').output.schema, opened),
  ...schemaViolations(tool('shared_terminal_send').output.schema, sent),
  ...schemaViolations(tool('shared_terminal_read').output.schema, readOut),
  ...schemaViolations(tool('shared_terminal_wait').output.schema, waitOut),
  ...schemaViolations(tool('shared_terminal_list').output.schema, listOut),
  ...schemaViolations(tool('shared_terminal_search').output.schema, found),
  ...schemaViolations(tool('shared_terminal_search').output.schema, foundAll),
  ...schemaViolations(tool('shared_terminal_signal').output.schema, signalOut),
  ...(closedOut ? schemaViolations(closedOut.definition.output.schema, closedOut.value) : []),
];
check('every tool output satisfies its declared schema (v0.12.2: read/send/wait must not require textCol)',
  violations.length === 0, violations.join('; '));
check('textCol is declared optional on search matches only',
  JSON.stringify(tool('shared_terminal_search').output.schema).includes('"textCol":{') === true
  && ['shared_terminal_read', 'shared_terminal_send', 'shared_terminal_wait'].every((name) => !JSON.stringify(tool(name).output.schema).includes('textCol')));

const failed = results.filter((entry) => !entry.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
