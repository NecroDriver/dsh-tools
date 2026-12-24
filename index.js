// dsh-tools — desktop utilities for DeepSeek Harness (Host half).
//
// v0.1 capability: restart the desktop app. The Client half adds a "更多/More"
// button to the Windows caption menubar (the strip that renders 应用/编辑);
// its dropdown calls POST /api/dsh-tools { method:'restart' } on the route
// registered here. The handler verifies the desktop context (parent process is
// the DeepSeek Harness executable recorded in DSH_NODE_EXECUTABLE), then spawns
// a detached PowerShell helper that stops the app and this Host, waits for both
// to exit, and relaunches the executable. The helper logs to
// %TEMP%/dsh-tools-restart.log.
//
// Route shape mirrors dsh-im-notify's settings-rpc (production-proven in this
// profile): webServer `exact` registration as leg 1, connection.fetch as the
// hot-reload fallback leg, loopback-only admission, plus a same-origin
// Sec-Fetch-Site check so other local browser pages cannot trigger a restart.
//
// apply() returns immediately; the only async work rides per-request.

import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';

const execFileAsync = promisify(execFile);

export const name = 'dsh-tools';

// Services this Host half touches. Cordis refuses undeclared ctx member reads
// (the exact failure was: cannot get property "connection" without inject) and
// only calls apply() once every listed service is live, so both legs below can
// access ctx.webServer / ctx.connection directly.
export const inject = ['webServer', 'connection'];

// Single source of truth for the running generation; dev.ping reports it so the
// Client can confirm a hot reload actually swapped this module.
const MODULE_VERSION = 'v0.13.5';

const RPC_KEY = 'dsh-tools';
const HELPER_PATH = join(tmpdir(), 'dsh-tools-restart.ps1');
const HELPER_LOG = join(tmpdir(), 'dsh-tools-restart.log');
// Host stdout only reaches an in-memory tail inside the desktop app, so every
// request/decision also lands here for post-mortem diagnosis.
const DEBUG_LOG = join(tmpdir(), 'dsh-tools-debug.log');

function debugLog(line) {
  try {
    appendFileSync(DEBUG_LOG, `${new Date().toISOString()} [pid ${process.pid}] ${line}\n`, 'utf8');
  } catch { /* diagnostics must never break a request */ }
}

// No template interpolation on purpose: the script body must stay literal.
// PowerShell format strings ("-f") avoid any "${" sequence.
const RESTART_HELPER_PS1 = [
  'param(',
  '  [Parameter(Mandatory=$true)][string]$ExePath,',
  '  [Parameter(Mandatory=$true)][int]$AppPid,',
  '  [Parameter(Mandatory=$true)][int]$HostPid,',
  '  [string]$RelaunchArgs = \'\'',
  ')',
  '$ErrorActionPreference = \'Continue\'',
  '$log = Join-Path ([System.IO.Path]::GetTempPath()) \'dsh-tools-restart.log\'',
  'function Write-Log([string]$message) {',
  '  try { Add-Content -LiteralPath $log -Value ("{0} {1}" -f (Get-Date -Format o), $message) } catch {}',
  '}',
  '$parentPid = 0',
  'try { $parentPid = [int](Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId } catch {}',
  'Write-Log ("restart helper start exe={0} appPid={1} hostPid={2} parentPid={3}" -f $ExePath, $AppPid, $HostPid, $parentPid)',
  '# Let the RPC response flush back to the browser before tearing anything down.',
  'Start-Sleep -Milliseconds 1800',
  '# Snapshot the Host\'s children (session hosts, node helpers) BEFORE the kill:',
  '# on Windows they would otherwise orphan and leak across restarts.',
  '$childPids = @()',
  'try { $childPids = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$HostPid" -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.ProcessId }) } catch {}',
  '$app = Get-Process -Id $AppPid -ErrorAction SilentlyContinue',
  'if ($null -eq $app) {',
  '  Write-Log ("app pid {0} already gone; relaunching only" -f $AppPid)',
  '} else {',
  '  $appPath = \'\'',
  '  try { $appPath = $app.Path } catch {}',
  '  if ($appPath -and ([string]::Compare($appPath, $ExePath, $true) -ne 0)) {',
  '    Write-Log ("ABORT: pid {0} runs {1}, expected {2}" -f $AppPid, $appPath, $ExePath)',
  '    exit 3',
  '  }',
  '  try { Stop-Process -Id $AppPid -Force -ErrorAction Stop; Write-Log ("stopped app pid {0}" -f $AppPid) } catch { Write-Log ("stop app failed: {0}" -f $_.Exception.Message) }',
  '}',
  '# The Host (this script\'s grandparent) can outlive a force-stopped app; stop it explicitly.',
  'try {',
  '  if (Get-Process -Id $HostPid -ErrorAction SilentlyContinue) {',
  '    Stop-Process -Id $HostPid -Force -ErrorAction Stop',
  '    Write-Log ("stopped host pid {0}" -f $HostPid)',
  '  }',
  '} catch { Write-Log ("stop host failed: {0}" -f $_.Exception.Message) }',
  '# Stop the Host\'s children (snapshot + late spawns) so nothing leaks.',
  '$targets = @($childPids)',
  'try { $targets += @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$HostPid" -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.ProcessId }) } catch {}',
  '$targets = @($targets | Sort-Object -Unique)',
  'foreach ($cpid in $targets) {',
  '  try { Stop-Process -Id $cpid -Force -ErrorAction Stop; Write-Log ("stopped host child pid {0}" -f $cpid) } catch { }',
  '}',
  '$deadline = (Get-Date).AddSeconds(20)',
  '$appAlive = $false',
  '$hostAlive = $false',
  '$childrenAlive = 0',
  'do {',
  '  Start-Sleep -Milliseconds 250',
  '  $appAlive = [bool](Get-Process -Id $AppPid -ErrorAction SilentlyContinue)',
  '  $hostAlive = [bool](Get-Process -Id $HostPid -ErrorAction SilentlyContinue)',
  '  $childrenAlive = 0',
  '  foreach ($cpid in $targets) { if (Get-Process -Id $cpid -ErrorAction SilentlyContinue) { $childrenAlive++ } }',
  '} while (($appAlive -or $hostAlive -or $childrenAlive -gt 0) -and ((Get-Date) -lt $deadline))',
  'Write-Log ("exit wait done appAlive={0} hostAlive={1} childrenAlive={2}" -f $appAlive, $hostAlive, $childrenAlive)',
  'try {',
  '  $relaunchAt = Get-Date',
  '  if ($RelaunchArgs) {',
  '    Start-Process -FilePath $ExePath -WorkingDirectory (Split-Path -Parent $ExePath) -ArgumentList $RelaunchArgs',
  '  } else {',
  '    Start-Process -FilePath $ExePath -WorkingDirectory (Split-Path -Parent $ExePath)',
  '  }',
  '  Write-Log ("relaunched {0}" -f $ExePath)',
  '  # Observe the fresh process so "it did not come back" reports have evidence.',
  '  $exeName = [System.IO.Path]::GetFileName($ExePath)',
  '  $observed = 0',
  '  foreach ($i in 1..20) {',
  '    Start-Sleep -Milliseconds 500',
  '    $cand = @(Get-CimInstance Win32_Process -Filter ("Name=\'{0}\'" -f $exeName) -ErrorAction SilentlyContinue | Where-Object { $_.CreationDate -and $_.CreationDate -gt $relaunchAt.AddSeconds(-1) })',
  '    if ($cand.Count -gt 0) { $observed = [int]$cand[0].ProcessId; break }',
  '  }',
  '  if ($observed -gt 0) {',
  '    Write-Log ("relaunch observed pid={0}" -f $observed)',
  '  } else {',
  '    Write-Log \'relaunch NOT observed within 10s\'',
  '  }',
  '} catch {',
  '  Write-Log ("relaunch failed: {0}" -f $_.Exception.Message)',
  '}',
  'Write-Log \'restart helper done\'',
].join('\n');

/** The exact helper script shipped to %TEMP% and spawned by a restart (exported for tests). */
export const RESTART_HELPER_SOURCE = RESTART_HELPER_PS1;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The real client validator (dsh-client-connection lib/types/client/rpc.js
// parseConnectionResponse) rejects failure results whose error lacks a record
// `details` — that exact bug surfaced as "connection: invalid server-response
// failure" in the UI. Every failure therefore carries a record `details`.
function failure(code, message, details = {}) {
  return { ok: false, error: { code, message, details: isRecord(details) ? details : {} } };
}

// ---- admission (mirror dsh-im-notify: loopback only, plus same-origin) ----

function isLoopbackAuthority(authority) {
  if (!authority) return false;
  try {
    const url = new URL(`http://${authority}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
    const hostname = url.hostname.replace(/\.$/, '');
    return hostname === 'localhost' || hostname === '[::1]'
      || /^127\.\d+\.\d+\.\d+$/.test(hostname);
  } catch {
    return false;
  }
}

function isLoopbackOrigin(origin) {
  if (origin === null || origin === undefined) return true; // non-browser client
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLoopbackAuthority(url.host);
  } catch {
    return false;
  }
}

/** Reject cross-site browser requests (Sec-Fetch-Site); non-browser clients pass. */
function passesFetchSite(site) {
  if (typeof site !== 'string' || site === '') return true;
  return site === 'same-origin';
}

// ---- desktop context + restart ----

// Desktop install image name (e.g. "DeepSeek Harness.exe"), used to bootstrap
// the executable path when the Host process env lacks DSH_NODE_EXECUTABLE.
const HARNESS_EXE_PATTERN = /deepseek[^\\/]*\.exe$/i;

function desktopFacts() {
  const envExe = typeof process.env.DSH_NODE_EXECUTABLE === 'string'
    && process.env.DSH_NODE_EXECUTABLE.trim() !== '' ? process.env.DSH_NODE_EXECUTABLE : '';
  const appPid = typeof process.ppid === 'number' && process.ppid > 4 ? process.ppid : null;
  return {
    desktop: envExe !== '' && appPid !== null,
    appExe: envExe,
    envExe,
    appPid,
    hostPid: process.pid,
    helperLog: HELPER_LOG,
    debugLog: DEBUG_LOG,
  };
}

/** Read another process' image path via PowerShell (read-only probe). */
async function processImagePath(pid) {
  try {
    const command = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; (Get-Process -Id '
      + `${pid}).Path`;
    const { stdout } = await execFileAsync('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', command],
      { timeout: 8000, windowsHide: true });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Resolve the desktop context, probing the parent's image when needed.
 * `probe` runs the PowerShell read; keep it off read-only `restart.plan` so the
 * menu stays snappy — plan reports env facts only, restart verifies for real.
 */
async function resolveDesktop(probe) {
  const facts = { ...desktopFacts(), parentPath: null };
  if (probe === true && facts.appPid !== null) {
    facts.parentPath = await processImagePath(facts.appPid);
    // Bootstrap the exe from the parent's own image when the env var is absent
    // (Host children may not inherit DSH_NODE_EXECUTABLE) and it is
    // recognizably the desktop harness binary.
    if (facts.appExe === '' && facts.parentPath !== null
      && HARNESS_EXE_PATTERN.test(facts.parentPath)) {
      facts.appExe = facts.parentPath;
    }
    facts.desktop = facts.appExe !== '' && facts.appPid !== null && facts.parentPath !== null;
  }
  return facts;
}

function samePath(a, b) {
  return typeof a === 'string' && typeof b === 'string'
    && a.trim().toLowerCase() === b.trim().toLowerCase();
}

let restartScheduled = false;

async function handleRestart(payload) {
  const facts = await resolveDesktop(true);
  const diag = {
    envExe: facts.envExe, appExe: facts.appExe, appPid: facts.appPid,
    parentPath: facts.parentPath, hostPid: facts.hostPid,
  };
  debugLog(`restart decision env=${facts.envExe ? 'set' : 'absent'} parent=${facts.parentPath ?? 'none'}`);
  if (!facts.desktop || facts.parentPath === null) {
    return failure('not-desktop',
      'Restart is only available when DeepSeek Harness runs as the desktop app '
      + '(no recognizable desktop parent process was found for this Host).', diag);
  }
  if (!existsSync(facts.appExe)) {
    return failure('app-missing', `Application executable not found: ${facts.appExe}`, diag);
  }
  if (!samePath(facts.parentPath, facts.appExe)) {
    return failure('parent-mismatch',
      `Refusing to restart: parent process ${facts.appPid} runs '${facts.parentPath}', `
      + `expected '${facts.appExe}'.`, diag);
  }
  if (restartScheduled) {
    return { ok: true, value: { status: 'already-scheduled', ...facts, ...diag } };
  }
  if (isRecord(payload) && payload.dryRun === true) {
    return { ok: true, value: { status: 'dry-run', ...facts, ...diag } };
  }
  writeFileSync(HELPER_PATH, RESTART_HELPER_PS1, 'utf8');
  const launched = launchRestartHelper(facts, payload);
  if (launched.error !== undefined) {
    return failure('internal', launched.error, diag);
  }
  restartScheduled = true;
  debugLog(`restart scheduled (two-stage) appPid=${facts.appPid} hostPid=${facts.hostPid} exe=${facts.appExe}`);
  return { ok: true, value: { status: 'scheduled', ...facts, ...diag } };
}

/**
 * v0.2.4 launch strategy: a plain (NON-detached — `detached: true` children
 * die silently under the Electron runtime, proven by scripts/test-matrix.cjs)
 * short-lived PowerShell wrapper whose only job is to Invoke-CimMethod
 * Win32_Process.Create the real helper. The helper thereby runs under
 * WmiPrvSE, outside the app's process tree and any job object, exactly like
 * the manually-validated restart. The wrapper exits within ~1s; killing
 * starts only after the helper's own 1.8s grace sleep.
 * Exported so scripts/test-two-stage.cjs exercises the exact production path.
 */
export function launchRestartHelper(facts, payload) {
  const q = (s) => `"${s}"`;
  if (/[']/.test(facts.appExe) || /[']/.test(HELPER_PATH)) {
    return { error: 'restart paths contain unsupported quote characters' };
  }
  const innerArgs = [
    '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', q(HELPER_PATH),
    '-ExePath', q(facts.appExe),
    '-AppPid', String(facts.appPid),
    '-HostPid', String(facts.hostPid),
  ];
  if (isRecord(payload) && typeof payload.relaunchArgs === 'string' && payload.relaunchArgs !== '') {
    innerArgs.push('-RelaunchArgs', q(payload.relaunchArgs));
  }
  const wrapper = [
    "$ErrorActionPreference='Continue'",
    `$inner = '${innerArgs.join(' ')}'`,
    'Start-Sleep -Milliseconds 600',
    // ShowWindow=0 (SW_HIDE): WMI Create otherwise opens a VISIBLE console for
    // the helper — the "big black box" the user complained about.
    '$startup = New-CimInstance -CimClass (Get-CimClass -ClassName Win32_ProcessStartup) -Property @{ ShowWindow = 0 } -ClientOnly',
    "$created = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ('powershell.exe ' + $inner); ProcessStartupInformation = $startup }",
    "if (-not $created -or -not $created.ProcessId) { Start-Process -FilePath 'powershell.exe' -ArgumentList $inner -WindowStyle Hidden }",
  ].join('; ');
  const child = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', wrapper],
    { stdio: 'ignore', windowsHide: true });
  child.on('error', (error) => debugLog(`wrapper spawn error: ${String(error?.message ?? error)}`));
  child.on('exit', (code, signal) => debugLog(`wrapper exited code=${code} signal=${signal ?? ''}`));
  child.unref();
  return { child };
}

const METHODS = {
  restart: handleRestart,
  'restart.plan': async () => ({ ok: true, value: { ...desktopFacts(), scheduled: restartScheduled } }),
  'dev.ping': async () => ({ ok: true, value: { version: MODULE_VERSION, pid: process.pid } }),
  'debug.beacon': async (payload) => {
    debugLog(`beacon ${JSON.stringify(payload ?? {})}`);
    return { ok: true, value: { received: true } };
  },
  'dev.reconcile': handleDevReconcile,
  'dev.reload': handleDevReload,
  'dev.tools': async () => ({ ok: true, value: { ...stToolsStatus, names: [...stToolsStatus.names], skill: { ...stSkillStatus } } }),
  suggest: handleSuggest,
  'suggest.auto': handleSuggestAuto,
  optimize: handleOptimize,
  'settings.get': async () => ({ ok: true, value: { settings: getSettings() } }),
  'settings.set': handleSettingsSet,
  'models.list': handleModelsList,
  'mode.list': handleModeList,
  'mode.switch': handleModeSwitch,
  'sc.repos': handleScRepos,
  'sc.status': handleScStatus,
  'sc.diff': handleScDiff,
  'sc.image': handleScImage,
  'sc.log': handleScLog,
  'sc.commitMessage': handleScCommitMessage,
  'sc.commit': handleScCommit,
  'sc.push': handleScPush,
  'sc.pull': handleScPull,
  'sc.revert': handleScRevert,
  'sc.prisma': handleScPrisma,
  'sc.run': handleScRun,
  'sc.procOutput': handleScProcOutput,
  'sc.procInput': handleScProcInput,
  'sc.procKill': handleScProcKill,
  'sc.rebaseAbort': handleScRebaseAbort,
  'st.list': async () => handleStList(),
  'st.create': handleStCreate,
  'st.rename': handleStRename,
  'st.read': async (payload) => handleStRead(payload),
  'st.search': async (payload) => handleStSearch(payload),
  'st.send': handleStSend,
  'st.wait': handleStWait,
  'st.signal': handleStSignal,
  'st.resize': handleStResize,
  'st.close': handleStClose,
  'usage.today': handleUsageToday,
};

// ---- settings: per-feature switches + assist model override ----
//
// Layout mirrors dsh-im-notify (all outside the package, survives reinstalls):
//   <dshHome>/integrations/dsh-tools/settings.json
// DSH_TOOLS_HOME overrides the directory wholesale (used by tests).

const DEFAULT_SETTINGS = Object.freeze({
  // openSidebar: expand the right sidebar once when a Session the user has
  // just created comes on screen (the app itself always starts it collapsed).
  // autoSuggest: after each completed AI turn draft an "intended reply" that
  // the composer shows as grey ghost text (Tab accepts it).
  // st: the 共享终端 sidebar tab / popup window (shared_terminal_* tools are
  // registered regardless; the switch only hides the UI).
  features: { moreMenu: true, generate: true, optimize: true, history: true, sc: true, phrases: true, usage: true, openSidebar: true, autoSuggest: true, st: true, modeSwitch: true },
  model: { provider: '', model: '' },   // '' = follow the app's default model
  sc: { roots: [] },                    // extra source-control scan roots (absolute dirs)
  phrases: [],                          // quick phrases floating above the composer (max 5)
});

const PHRASES_MAX = 5;
const PHRASE_MAX_LEN = 200;

/** Strings only: trim, truncate, drop empties, dedupe, cap at PHRASES_MAX. */
function normalizePhrases(list) {
  if (!Array.isArray(list)) return [];
  const cleaned = [];
  for (const candidate of list) {
    if (typeof candidate !== 'string') continue;
    const text = candidate.trim().slice(0, PHRASE_MAX_LEN);
    if (text === '' || cleaned.includes(text) || cleaned.length >= PHRASES_MAX) continue;
    cleaned.push(text);
  }
  return cleaned;
}

function settingsDirectory() {
  // DSH_TOOLS_HOME replaces the state directory wholesale (tests); the real
  // layout mirrors dsh-im-notify: <dshHome>/integrations/dsh-tools.
  if (process.env.DSH_TOOLS_HOME) return resolve(process.env.DSH_TOOLS_HOME);
  const base = process.env.DSH_HOME ?? join(homedir(), '.dsh');
  return resolve(base, 'integrations', 'dsh-tools');
}

function settingsFile() {
  return join(settingsDirectory(), 'settings.json');
}

function mergeSettings(stored) {
  const merged = {
    features: { ...DEFAULT_SETTINGS.features },
    model: { ...DEFAULT_SETTINGS.model },
    sc: { roots: [] },
    phrases: [],
  };
  if (isRecord(stored?.features)) {
    for (const key of Object.keys(merged.features)) {
      if (typeof stored.features[key] === 'boolean') merged.features[key] = stored.features[key];
    }
  }
  if (isRecord(stored?.model)) {
    if (typeof stored.model.provider === 'string') merged.model.provider = stored.model.provider;
    if (typeof stored.model.model === 'string') merged.model.model = stored.model.model;
  }
  if (Array.isArray(stored?.sc?.roots)) {
    merged.sc.roots = stored.sc.roots
      .filter((root) => typeof root === 'string' && root.trim() !== '')
      .slice(0, 32);
  }
  if (Array.isArray(stored?.phrases)) {
    merged.phrases = normalizePhrases(stored.phrases);
  }
  return merged;
}

let cachedSettings = null;

/** Current settings (defaults merged with settings.json); never throws. */
export function getSettings() {
  if (cachedSettings !== null) return cachedSettings;
  let stored = null;
  try {
    stored = JSON.parse(readFileSync(settingsFile(), 'utf8'));
  } catch { /* absent or corrupt → defaults */ }
  cachedSettings = mergeSettings(stored);
  return cachedSettings;
}

function saveSettings(next) {
  cachedSettings = next;
  try {
    const file = settingsFile();
    mkdirSync(settingsDirectory(), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    renameSync(tmp, file);
  } catch (error) {
    debugLog(`settings save failed: ${String(error?.message ?? error)}`);
  }
  return next;
}

async function handleSettingsSet(payload) {
  if (!isRecord(payload)) return failure('bad-request', 'settings.set needs an object payload.');
  const current = getSettings();
  const next = mergeSettings(current);
  let changed = false;
  if (isRecord(payload.features)) {
    for (const key of Object.keys(next.features)) {
      if (typeof payload.features[key] === 'boolean' && payload.features[key] !== next.features[key]) {
        next.features[key] = payload.features[key];
        changed = true;
      }
    }
  }
  if (isRecord(payload.model)) {
    const provider = typeof payload.model.provider === 'string' ? payload.model.provider.trim() : next.model.provider;
    const model = typeof payload.model.model === 'string' ? payload.model.model.trim() : next.model.model;
    if (provider !== next.model.provider || model !== next.model.model) {
      // A half-set override (provider without model) would surprise suggest;
      // require both or neither.
      const bothEmpty = provider === '' && model === '';
      const bothSet = provider !== '' && model !== '';
      if (!bothEmpty && !bothSet) {
        return failure('bad-request', 'Model override needs both provider and model, or neither (empty strings).');
      }
      next.model = { provider, model };
      changed = true;
    }
  }
  if (isRecord(payload.sc) && Array.isArray(payload.sc.roots)) {
    const cleaned = [];
    const seenRoots = new Set();
    for (const candidate of payload.sc.roots) {
      if (cleaned.length >= 32) break;
      if (typeof candidate !== 'string' || candidate.trim() === '') continue;
      const absolute = resolve(candidate.trim());
      const key = absolute.toLowerCase();
      if (seenRoots.has(key)) continue;
      seenRoots.add(key);
      cleaned.push(absolute);
    }
    if (cleaned.join('\n') !== next.sc.roots.join('\n')) {
      next.sc.roots = cleaned;
      changed = true;
    }
  }
  if (Array.isArray(payload.phrases)) {
    const cleanedPhrases = normalizePhrases(payload.phrases);
    if (cleanedPhrases.join('\u0001') !== next.phrases.join('\u0001')) {
      next.phrases = cleanedPhrases;
      changed = true;
    }
  }
  if (changed) {
    saveSettings(next);
    debugLog(`settings updated ${JSON.stringify(next)}`);
  }
  return { ok: true, value: { settings: next } };
}

async function handleModelsList() {
  if (llmService === null || typeof llmService.prepareCall !== 'function') {
    return failure('llm-unavailable', 'The llm service is not available in this Host; model listing needs it.');
  }
  let providers = [];
  try {
    providers = await llmService.listProviders();
    if (!Array.isArray(providers)) providers = [];
  } catch (error) {
    return failure('llm-call', `listProviders failed: ${String(error?.message ?? error)}`);
  }
  const groups = [];
  for (const info of providers.slice(0, 12)) {
    const provider = typeof info?.id === 'string' ? info.id : (typeof info?.name === 'string' ? info.name : null);
    if (provider === null) continue;
    let models = [];
    try {
      const list = await llmService.listModels(provider);
      if (Array.isArray(list)) {
        models = list.map((m) => {
          const id = typeof m?.id === 'string' ? m.id : (typeof m?.model === 'string' ? m.model : String(m ?? ''));
          const label = typeof m?.label === 'string' ? m.label : (typeof m?.displayName === 'string' ? m.displayName : id);
          return { id, label };
        }).filter((m) => m.id !== '');
      }
    } catch { /* provider without discovery still shows up */ }
    groups.push({
      provider,
      label: typeof info?.label === 'string' ? info.label : provider,
      models,
    });
  }
  let selection = null;
  try {
    const current = modelSelector !== null && typeof modelSelector.currentSelection === 'function'
      ? modelSelector.currentSelection() : null;
    if (current !== null && typeof current?.provider === 'string') {
      selection = { provider: current.provider, model: current.model ?? '' };
    }
  } catch { /* default selection is a bonus, not a requirement */ }
  const settings = getSettings();
  return {
    ok: true,
    value: {
      providers: groups,
      defaultSelection: selection,
      override: settings.model,
    },
  };
}

// ---- mode.list / mode.switch: change an existing Session's agent preset ----
//
// DSH fixes a Session's preset once a turn has started under it
// (agentPresetSelectable === 'started'): the built-in picker then refuses with
// `agent-preset/locked` and the header label is read-only. The registry's
// recompose() carries no such check — it rebinds a live Agent to another
// preset composition (mount + tools/change) — so a switch between turns is a
// recompose followed by the same `agent-preset/selected` event the built-in
// path records. The new composition applies from the NEXT turn; the log keeps
// the change so the header label updates and reloads honour it.
//
// Guard rails (mirrors the registry's select()): the Session needs a live
// Agent (it is open in this GUI) and no turn may be running; unknown or
// broken ids surface as the registry's own diagnostics. Switches are
// serialized per Session so two rapid clicks cannot interleave mounts.
let agentsService = null;
let agentPresetsService = null;
const modeSwitches = new Map();   // sessionId -> Promise tail

function modeServicesUnavailable() {
  return failure('presets-unavailable', 'The agents / agentPresets services are not available in this Host; mode switching needs both.');
}

function modeServicesReady() {
  return agentsService !== null && typeof agentsService.get === 'function'
    && agentPresetsService !== null && typeof agentPresetsService.list === 'function';
}

/** Resolve the live Agent a mode payload addresses; `{ error }` on failure. */
function liveAgentOf(payload) {
  const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (sessionId === '') return { error: failure('bad-request', 'mode.* needs a sessionId.') };
  const agent = agentsService.get(sessionId);
  if (agent === undefined || agent === null || !agent?.session) {
    return { error: failure('session-not-live', `No live Agent for session ${sessionId}; open it in the GUI first.`, { sessionId }) };
  }
  return { agent, sessionId };
}

// Registry rows for the shipped presets (standard/chat/ptc/minimal/cordis)
// carry no `name`/`description`: their copy lives in the locale dictionary,
// and the client resolves it by id (the registry's own display fold keys on
// `name === undefined`). Keep those fields absent instead of substituting the
// id, or the client would take a shipped preset for a user-authored one.
function presetView(row) {
  const name = typeof row?.name === 'string' && row.name !== '' ? row.name : undefined;
  const description = typeof row?.description === 'string' && row.description !== '' ? row.description : undefined;
  return {
    id: String(row?.id ?? ''),
    ...(name === undefined ? {} : { name }),
    ...(description === undefined ? {} : { description }),
    broken: typeof row?.broken === 'string' ? row.broken : '',
  };
}

// composedPreset(ctx) / presetForSession(session) answer a preset id string
// (registry src/index.ts:360, :115); accept a handle shape too, just in case.
function presetIdOf(value) {
  if (typeof value === 'string') return value === '' ? null : value;
  return typeof value?.id === 'string' && value.id !== '' ? value.id : null;
}

function recordedPresetOf(agent) {
  try {
    return presetIdOf(agentPresetsService.presetForSession(agent.session));
  } catch {
    return null;
  }
}

function composedPresetOf(agent) {
  try {
    return presetIdOf(agentPresetsService.composedPreset(agent.ctx));
  } catch {
    return null;
  }
}

function turnRunningOf(agent) {
  try {
    return agentsService.turnBoundaryOf(agent.session)?.openTurnStartSeq != null;
  } catch {
    return false;
  }
}

async function handleModeList(payload) {
  if (!modeServicesReady()) return modeServicesUnavailable();
  const live = liveAgentOf(payload);
  if (live.error !== undefined) return live.error;
  const { agent, sessionId } = live;
  let rows = [];
  try {
    rows = await agentPresetsService.list();
  } catch (error) {
    return failure('presets-call', `list failed: ${String(error?.message ?? error)}`);
  }
  const composed = composedPresetOf(agent);
  const recorded = recordedPresetOf(agent);
  return {
    ok: true,
    value: {
      sessionId,
      current: composed ?? recorded,
      composed,
      recorded,
      running: turnRunningOf(agent),
      presets: (Array.isArray(rows) ? rows : []).map(presetView),
    },
  };
}

async function handleModeSwitch(payload) {
  if (!modeServicesReady() || typeof agentPresetsService.recompose !== 'function') return modeServicesUnavailable();
  const live = liveAgentOf(payload);
  if (live.error !== undefined) return live.error;
  const { agent, sessionId } = live;
  const wanted = typeof payload?.agentPreset === 'string' ? payload.agentPreset.trim() : '';
  if (wanted === '') return failure('bad-request', 'mode.switch needs agentPreset.');
  // Serialize per Session (the registry does the same inside select()).
  const prior = modeSwitches.get(sessionId) ?? Promise.resolve();
  const turn = prior.then(async () => {
    if (turnRunningOf(agent)) {
      return failure('turn-running', 'A turn is running; the mode applies from the next turn, so wait for this one to finish.', { sessionId });
    }
    const from = composedPresetOf(agent) ?? recordedPresetOf(agent);
    if (from === wanted) return { ok: true, value: { sessionId, from, to: wanted, changed: false } };
    let preset;
    try {
      preset = await agentPresetsService.recompose(agent.ctx, wanted);
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : '';
      const details = isRecord(error?.details) ? error.details : {};
      if (code === 'agent-preset/not-found') {
        const available = Array.isArray(details.available) ? details.available.map(String) : [];
        return failure('preset-not-found', `Unknown mode: ${wanted}`, { sessionId, agentPreset: wanted, available });
      }
      if (code === 'agent-preset/invalid') {
        return failure('preset-broken', String(details.reason ?? error?.message ?? 'The mode is broken.'), { sessionId, agentPreset: wanted });
      }
      return failure('preset-switch', `recompose failed: ${String(error?.message ?? error)}`, { sessionId, agentPreset: wanted, code });
    }
    const to = String(preset?.id ?? wanted);
    try {
      agent.session.append('agent-preset/selected', { agentPreset: to });
    } catch (error) {
      // The composition is live for this run but the log did not record it:
      // say so instead of pretending the switch failed.
      return failure('preset-record', `Switched but the log did not record it: ${String(error?.message ?? error)}`, { sessionId, from, to });
    }
    return { ok: true, value: { sessionId, from, to, changed: true } };
  });
  const guard = turn.catch(() => undefined);
  modeSwitches.set(sessionId, guard);
  try { return await turn; } finally {
    if (modeSwitches.get(sessionId) === guard) modeSwitches.delete(sessionId);
  }
}

// ---- suggest / optimize: two assistants over one shared LLM pipeline ----
//
// The llm / agentDefaultModel services are captured through runtime child
// fibers (ctx.inject inside apply) instead of the static export: if this Host
// (e.g. the Web Host) does not provide them, the main fiber still boots and
// every other tool keeps working — suggest just reports llm-unavailable.
let llmService = null;
let modelSelector = null;

// ---- dev.reconcile: hot-reload installed plugin code without an app restart ----
//
// DSH ships an HMR service (bundle @deepseek-ai/dsh-hmr, present in Hosts that
// expose profileContext). Its reconcileProfile() recomposes the profile and
// replaces running plugins whose loaded files under the profile directory or
// its linked package targets changed on disk — including this plugin. That is
// the mechanism plugin installs flow through when the GUI applies them, and it
// is what makes "update code, reload, keep every session alive" possible.
let hmrService = null;

async function handleDevReconcile() {
  const hmr = hmrService;
  if (hmr === null || typeof hmr.reconcileProfile !== 'function' || typeof hmr.runExclusive !== 'function') {
    return failure('hmr-unavailable', 'This Host does not expose the hmr service; an app restart is required to pick up plugin changes.');
  }
  // Replacing this very module stops the fiber that is answering this RPC,
  // which would swallow the reply, so the reconciliation runs after the reply
  // is on the wire. Outcome lands in the debug log.
  setTimeout(() => {
    try {
      hmr.runExclusive(() => hmr.reconcileProfile())
        .then((result) => {
          debugLog(`dev.reconcile done: restartReason=${result?.restartReason ?? 'none'}`
            + ` pending=${(result?.pending ?? []).length} warnings=${(result?.warnings ?? []).length}`);
          for (const warning of result?.warnings ?? []) debugLog(`dev.reconcile warning: ${String(warning)}`);
        })
        .catch((error) => {
          debugLog(`dev.reconcile failed: ${String(error?.message ?? error)}`);
        });
    } catch (error) {
      debugLog(`dev.reconcile dispatch failed: ${String(error?.message ?? error)}`);
    }
  }, 0);
  return { ok: true, value: { scheduled: true } };
}

// ---- dev.reload: one click reloads BOTH halves of a plugin -------------------
//
// A plugin has a Host module (index.js — replaced by the hmr service's
// reconcileProfile, see handleDevReconcile) and a browser bundle (client.js).
// The browser half is re-executed in every open window by the client module
// system whenever the bundle's artifact revision (mtime, ctime, size) changes;
// @deepseek-ai/dsh-client-hmr stat-polls it, and clientModules.rebuilt(id)
// publishes a new generation at once. Touching the file bumps that revision
// without changing a byte, so even an unchanged client.js is remounted with
// fresh plugin state — the desktop equivalent of F5, which the Electron shell
// does not offer. Failing that, the caller refreshes the page itself.
let clientModulesService = null;
// The reconcile inside dev.reload disposes THIS module's service fibers before
// the client swap runs, so the captured service is also kept on globalThis
// (survives HMR swaps; the Host process is its lifetime).
const CLIENT_MODULES_KEY = '__dshToolsClientModules__';
const clientModules = () => clientModulesService ?? globalThis[CLIENT_MODULES_KEY] ?? null;

function publishClientReload() {
  const modules = clientModules();
  if (modules === null || typeof modules.rebuilt !== 'function' || typeof modules.artifactBaseline !== 'function') return 'unavailable';
  let baseline;
  try { baseline = modules.artifactBaseline(name); } catch { baseline = undefined; }
  if (baseline === undefined || typeof baseline.path !== 'string') return 'unavailable';
  try {
    const now = new Date();
    utimesSync(baseline.path, now, now);
    const rev = modules.rebuilt(name);
    return typeof rev === 'string' ? 'scheduled' : 'unavailable';
  } catch (error) {
    debugLog(`dev.reload client swap failed: ${String(error?.message ?? error)}`);
    return 'failed';
  }
}

async function handleDevReload() {
  const hmr = hmrService;
  const hmrReady = hmr !== null && typeof hmr.reconcileProfile === 'function' && typeof hmr.runExclusive === 'function';
  const modules = clientModules();
  const clientReady = modules !== null && typeof modules.rebuilt === 'function' && typeof modules.artifactBaseline === 'function';
  // Everything runs after the reply is on the wire: reconciling may replace this
  // very module (stopping the fiber that answers the RPC), and the browser swap
  // tears down the caller's plugin. The client bundle is republished only once
  // the Host is settled, so the fresh plugin boots against live routes.
  setTimeout(() => {
    const swap = () => debugLog(`dev.reload client: ${publishClientReload()}`);
    if (!hmrReady) { swap(); return; }
    try {
      hmr.runExclusive(() => hmr.reconcileProfile())
        .then((result) => {
          debugLog(`dev.reload reconcile done: restartReason=${result?.restartReason ?? 'none'}`
            + ` pending=${(result?.pending ?? []).length} warnings=${(result?.warnings ?? []).length}`);
          for (const warning of result?.warnings ?? []) debugLog(`dev.reload warning: ${String(warning)}`);
        })
        .catch((error) => {
          debugLog(`dev.reload reconcile failed: ${String(error?.message ?? error)}`);
        })
        .then(swap);
    } catch (error) {
      debugLog(`dev.reload dispatch failed: ${String(error?.message ?? error)}`);
      swap();
    }
  }, 400);
  return {
    ok: true,
    value: {
      scheduled: true,
      hmr: hmrReady ? 'scheduled' : 'unavailable',
      client: clientReady ? 'scheduled' : 'unavailable',
      version: MODULE_VERSION,
      pid: process.pid,
    },
  };
}

const SUGGEST_MAX_INPUT = 24000;   // chars of context sent to the model
const SUGGEST_MAX_TOKENS = 128;    // one short instruction — long output only repeats the reply
const OPTIMIZE_MAX_INPUT = 24000;
const OPTIMIZE_MAX_TOKENS = 900;
const ASSIST_TIMEOUT_MS = 60000;

const SUGGEST_SYSTEMS = {
  zh: `你在为用户起草下一条发给 AI 编程助手的消息。下面给出 AI 助手最近一轮的回复内容。这条消息的读者是 AI 不是人，写「给 AI 的指令」，不要写口语对话。

写法要求：
1. 开头就点明意图：用直接指令，或「确认：/继续：/修改：/补充：/回答：」这类前缀，让 AI 一眼看出要它做什么。
2. 去掉拟人化：不要寒暄、客套、感谢、致歉、情绪词和语气词（如「好的」「麻烦你了」「辛苦了」「谢谢」「请帮我」「我觉得」），不要 emoji。
3. 绝不复述上一轮回复：助手自己说过什么它自己知道。不要重抄它的方案、文件/路径清单、改动点、步骤、验收项或结论，不要把整份方案再列一遍。只写用户的决定或下一步，例如「确认，按方案 A 改。」「继续。」「就按默认的来。」。
4. 只有必须在多个选项或具体值之间挑一个时，才写出那个选项名/编号/值；不用「那个」「上面说的」这类指代，也不必原样抄上一轮已经写明的细节。
5. 只在确有依据时补一句范围或验收（如「只改 X，不要动 Y」）；不要编造上一轮没有的需求、参数、结论或用户没给过的信息。
6. 上一轮在等用户决策时，写出最可能的那个选项；实在无法推断，就让 AI 按最保守/默认方案继续，不要替用户臆造答案。
7. 极简：一句话，通常不超过 30 个汉字。不要分点、编号列表、小标题或代码块。与输入语言一致。

只输出这条消息正文本身：不要解释、不要引号、不要标题或代码围栏。`,
  en: `You draft the next message the user will send to an AI coding assistant. The latest assistant reply is provided below. The reader is an AI, not a person: write an instruction to the AI, not a chat message.

Rules:
1. Lead with the intent — a direct instruction or a short prefix such as "Confirm: / Continue: / Change: / Clarify: / Answer:" — so the AI sees at once what to do.
2. No anthropomorphism: no greetings, pleasantries, thanks, apologies, emotional filler or chatty particles ("ok", "thanks", "please", "sorry", "could you", "I think"), no emoji.
3. Never restate the previous reply: the assistant already knows what it said. Do not re-list its plan, file/path lists, change points, steps, acceptance items or conclusions. Write only the user's decision or next step, e.g. "Confirm: go with plan A.", "Continue.", "Use the default."
4. Name an option or value only when you must pick one among several; never refer to things as "that" or "as above", but do not copy details the reply already spelled out.
5. Add one line of scope or acceptance only when it follows from the reply (e.g. "only touch X, leave Y alone"); never invent requirements, parameters, conclusions or facts the reply does not contain.
6. When the reply is waiting for a decision, state the most likely option explicitly; if nothing can be inferred, tell the AI to proceed with the safest/default option — do not make up an answer for the user.
7. Ultra-short: one sentence, usually under 15 words. No bullets, numbered lists, headings or code blocks. Same language as the input.

Output only the message text itself: no explanations, quotes, headings or code fences.`,
};

const OPTIMIZE_SYSTEMS = {
  zh: `你在帮用户优化写给 AI 编程助手的提示词。下面是用户草拟的提示词原文。这条提示词的读者是 AI：目标是把原文改写成 AI 一眼能懂、能直接执行的指令。

改写要求：
1. 明确目标与期望结果；补齐原文缺失但必需的上下文与约束（范围、边界、不做什么）；理顺结构，必要时按「目标 / 约束 / 步骤或验收」分点，每点一行。
2. 去掉拟人化表达：寒暄、客套、感谢、致歉、情绪词和语气词（如「你好」「麻烦你了」「辛苦了」「谢谢」「帮我看下」「我觉得」）一律删除或改成直接指令；不要新增任何客套。
3. 不改变用户的意图、语言与技术选型，不新增原文没有的需求、参数或结论；原文信息不足时不要臆测，只把已有信息写清楚。
4. 保留原文中的代码、路径、标识符、专有名词与数字，原样照抄，不改写也不翻译。

只输出优化后的提示词本身：不要解释、前后缀、引号或代码围栏。`,
  en: `You improve a prompt the user is about to send to an AI coding assistant. The user's draft is provided below. The reader is an AI: rewrite the draft into an instruction the AI can understand at a glance and execute directly.

Rules:
1. Make the goal and expected outcome explicit; fill in context and constraints the draft needs but lacks (scope, boundaries, what NOT to do); organize it — when useful as "Goal / Constraints / Steps or acceptance", one point per line.
2. Strip anthropomorphic phrasing: greetings, pleasantries, thanks, apologies, emotional filler and chatty particles ("hi", "please", "thanks", "sorry", "could you take a look", "I think") are deleted or turned into direct instructions; add no new pleasantries.
3. Do not change the user's intent, language or technology choices, and do not invent requirements, parameters or conclusions the draft does not contain; when the draft lacks information, do not guess — state clearly only what is given.
4. Preserve code, paths, identifiers, proper nouns and numbers from the draft verbatim — never rewrite or translate them.

Output only the improved prompt itself: no explanations, wrappers, quotes, or code fences.`,
};

const COMMIT_MAX_TOKENS = 200;
// v0.8.2 sc.commit rejects >500 chars / control chars — the draft pipeline
// must stay inside the same budget so an AI draft never trips validation.
const SC_COMMIT_MSG_MAX = 500;

const COMMIT_SYSTEMS = {
  zh: '你在帮用户为一个 git 提交写 commit message。下面提供该仓库最近的提交标题（风格参考）和本次要提交的改动内容（diff）。请生成一条与仓库历史风格一致的 commit message：沿用历史的语言与格式（例如历史用 conventional commits 前缀「type(scope):」就照用），准确概括这些改动做了什么。硬性长度限制：首行不超过 72 个字符；全文（首行+空行+正文）总长不超过 400 个字符——正文只挑 2~4 个关键点，绝不逐文件罗列，小改动只写首行即可。只输出 commit message 本身：首行，需要时空一行接正文；不要任何解释、引号或代码围栏。',
  en: 'You write a commit message for one git commit. The repository\'s recent commit subjects (style reference) and the diff being committed are provided below. Produce a commit message consistent with the repository\'s history: same language and format as the history (e.g. keep conventional-commits "type(scope):" prefixes if the history uses them), accurately summarizing what these changes do. Hard length limits: first line ≤72 characters; the whole message (subject + blank line + body) stays under 400 characters total — in the body pick only 2-4 key points, never enumerate file by file, and a subject-only message is fine for small changes. Output only the commit message itself: subject line, optionally a blank line then a body; no explanations, quotes, or code fences.',
};

/** Extract and normalize the text a suggest draft will be based on. */
export function prepareSuggestInput(rawReply) {
  const text = String(rawReply ?? '').replace(/\u00a0/g, ' ').trim();
  if (text === '') return '';
  return text.length > SUGGEST_MAX_INPUT
    ? `…${text.slice(text.length - SUGGEST_MAX_INPUT)}` : text;
}

/** Normalize the model output into a paste-ready draft. */
export function cleanSuggestDraft(raw) {
  let draft = String(raw ?? '').trim();
  const fenced = draft.match(/^```[a-z]*\n([\s\S]*?)\n```$/i);
  if (fenced !== null) draft = fenced[1].trim();
  draft = draft.replace(/^[「"“'‘]+/, '').replace(/[」"”'’]+$/, '').trim();
  if (draft.length > 2000) draft = draft.slice(0, 2000);
  return draft;
}

// v0.8.2 commit drafts must survive sc.commit validation (1-500 chars, no
// control characters). Model streams can carry CRLF line endings — \r is a
// control char — and can run long, so normalize both before the draft lands
// in the message textarea.
export function cleanCommitDraft(raw) {
  let draft = cleanSuggestDraft(raw);
  draft = draft.replace(/\r\n?/g, '\n');
  draft = draft.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ');
  draft = draft.replace(/ {2,}/g, ' ').trim();
  if (draft.length > SC_COMMIT_MSG_MAX) {
    draft = draft.slice(0, SC_COMMIT_MSG_MAX);
    const lastBreak = draft.lastIndexOf('\n');
    if (lastBreak >= 72) draft = draft.slice(0, lastBreak); // cut on a line boundary when one fits
    draft = draft.trimEnd();
  }
  return draft;
}

/** Resolve which model an assist call uses: user override → app default. */
function resolveAssistRoute() {
  const settings = getSettings();
  if (settings.model.provider !== '' && settings.model.model !== '') {
    return { route: { provider: settings.model.provider, model: settings.model.model }, source: 'override' };
  }
  try {
    const selection = modelSelector !== null && typeof modelSelector.currentSelection === 'function'
      ? modelSelector.currentSelection() : null;
    if (selection !== null && typeof selection?.provider === 'string') {
      return { route: selection, source: 'default' };
    }
  } catch (error) {
    debugLog(`assist model selection failed: ${String(error?.message ?? error)}`);
  }
  return { route: {}, source: 'none' };
}

/** Shared streaming pipeline for suggest/optimize; returns a dispatch result. */
async function runAssist(kind, payload) {
  const lang = payload.lang === 'en' ? 'en' : 'zh';
  const input = prepareSuggestInput(payload.source);
  if (input === '') {
    return failure('empty-context', kind === 'optimize'
      ? 'The composer is empty — write a draft prompt first.'
      : 'No assistant reply text was provided to draft from.');
  }
  if (llmService === null || typeof llmService.prepareCall !== 'function') {
    return failure('llm-unavailable',
      'The llm service is not available in this Host; this feature needs it.');
  }
  const { route } = resolveAssistRoute();
  if (typeof route.provider !== 'string' || route.provider === '') {
    return failure('no-model', 'No model is configured for this feature (see dsh-tools settings).');
  }
  const systems = kind === 'optimize' ? OPTIMIZE_SYSTEMS
    : kind === 'commit' ? COMMIT_SYSTEMS : SUGGEST_SYSTEMS;
  const maxTokens = kind === 'optimize' ? OPTIMIZE_MAX_TOKENS
    : kind === 'commit' ? COMMIT_MAX_TOKENS : SUGGEST_MAX_TOKENS;
  const started = Date.now();
  const signal = AbortSignal.timeout(ASSIST_TIMEOUT_MS);
  let call;
  try {
    call = await llmService.prepareCall({ provider: route.provider, model: route.model, maxTokens }, signal);
  } catch (error) {
    return failure('llm-call', String(error?.message ?? error), { provider: route.provider });
  }
  const message = {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: input }],
    source: { kind: 'dsh-tools' },
  };
  const options = {
    ...call.config,
    messages: [message],
    system: systems[lang],
    purpose: `dsh-tools-${kind}`,
    signal,
  };
  let raw = '';
  try {
    for await (const chunk of call.stream(options)) {
      if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') raw += chunk.text;
    }
  } catch (error) {
    return failure('llm-stream', String(error?.message ?? error), { provider: route.provider });
  }
  const draft = kind === 'commit' ? cleanCommitDraft(raw) : cleanSuggestDraft(raw);
  if (draft === '') {
    return failure('empty-draft', 'The model returned no usable text.');
  }
  debugLog(`${kind} ok in=${input.length}ch out=${draft.length}ch ${Date.now() - started}ms`);
  return { ok: true, value: { draft, lang } };
}

async function handleSuggest(payload) {
  if (!isRecord(payload) || typeof payload.lastReply !== 'string') {
    return failure('empty-context', 'No assistant reply text was provided to draft from.');
  }
  return runAssist('suggest', { source: payload.lastReply, lang: payload.lang });
}

// ---- auto suggested reply (ghost text in the composer) --------------------
//
// Every completed turn publishes its last assistant text through the Host's
// `session/event` feed. The Client asks `suggest.auto` as soon as the composer
// sees the turn finish; the Host drafts the intended reply from the LOGGED
// text (never from scraped DOM) and caches the result per Session, so
// re-renders, retries and tab switches never re-bill the model for one turn.

const AUTO_SUGGEST_TTL_MS = 30 * 60_000;   // a cached draft stays reusable this long
const AUTO_SUGGEST_MAX_SESSIONS = 32;      // bound memory when many Sessions are open

/** sessionId → { seq, turn, lastReply, time } for the latest completed turn. */
const autoSuggestTurnEnds = new Map();
/** sessionId → { seq, state: 'pending' | 'ready' | 'failed', draft, time, promise }. */
const autoSuggestCache = new Map();

function pruneAutoSuggestMaps() {
  for (const map of [autoSuggestTurnEnds, autoSuggestCache]) {
    if (map.size <= AUTO_SUGGEST_MAX_SESSIONS) continue;
    const ordered = [...map.entries()].sort((a, b) => (b[1]?.time ?? 0) - (a[1]?.time ?? 0));
    for (const [key] of ordered.slice(AUTO_SUGGEST_MAX_SESSIONS)) map.delete(key);
  }
}

/** Plain text of an AssistantMessage (text blocks joined with newlines, trimmed). */
export function assistantTextOf(message) {
  const content = Array.isArray(message?.content) ? message.content : [];
  const parts = [];
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text);
  }
  return parts.join('\n').trim();
}

/**
 * Text of the last non-interrupted assistant message logged for `turn`,
 * scanning the Session log backwards from `endSeq`. Returns '' when the
 * Session object exposes no readable log or nothing was said in that turn.
 */
export function lastAssistantTextOfTurn(session, turn, endSeq) {
  if (session === null || typeof session !== 'object') return '';
  try {
    const from = Number.isInteger(endSeq) ? endSeq : (typeof session.seq === 'number' ? session.seq : 0);
    if (typeof session.eventAt === 'function') {
      let fallback = '';
      for (let seq = from - 1; seq >= 0; seq -= 1) {
        const event = session.eventAt(seq);
        if (event === undefined) break;
        if (event.type === 'turn/start' && event.data?.turn === turn) break;   // left the turn
        if (event.type !== 'assistant/message' || event.data?.turn !== turn) continue;
        if (event.data.interrupted === true) { fallback = fallback || assistantTextOf(event.data.message); continue; }
        const text = assistantTextOf(event.data.message);
        if (text !== '') return text;
      }
      if (fallback.trim() !== '') return fallback;
      return '';
    }
    const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : [];
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (event?.type === 'turn/start' && event.data?.turn === turn) break;
      if (event?.type !== 'assistant/message' || event.data?.turn !== turn || event.data?.interrupted === true) continue;
      const text = assistantTextOf(event.data.message);
      if (text !== '') return text;
    }
  } catch (error) {
    debugLog(`auto-suggest read failed: ${String(error?.message ?? error)}`);
  }
  return '';
}

/** `session/event` listener: remember the last assistant text of each completed turn. */
export function onSessionEvent(session, event) {
  if (event?.type !== 'turn/end' || event.data?.reason?.kind !== 'completed') return;
  const sessionId = typeof session?.id === 'string' ? session.id : '';
  if (sessionId === '' || session.header?.origin === 'subagent') return;
  const { turn } = event.data;
  const lastReply = lastAssistantTextOfTurn(session, turn, event.seq);
  if (lastReply === '') {
    autoSuggestTurnEnds.delete(sessionId);
    return;
  }
  autoSuggestTurnEnds.set(sessionId, { seq: event.seq, turn, lastReply, time: Date.now() });
  pruneAutoSuggestMaps();
}

/** `suggest.auto` — draft the intended reply for the Session's latest completed turn. */
async function handleSuggestAuto(payload) {
  if (!isRecord(payload) || typeof payload.sessionId !== 'string' || payload.sessionId === '') {
    return failure('bad-request', 'suggest.auto needs the sessionId of the composer.');
  }
  if (getSettings().features.autoSuggest === false) {
    return failure('disabled', 'Auto suggested reply is switched off in dsh-tools settings.');
  }
  const sessionId = payload.sessionId;
  const lang = payload.lang === 'en' ? 'en' : 'zh';
  // Source text: the logged assistant reply; the Client's DOM scrape is only a
  // fallback (e.g. after a Host reload that emptied the turn map).
  const turnEnd = autoSuggestTurnEnds.get(sessionId);
  const source = turnEnd !== undefined ? turnEnd.lastReply
    : (typeof payload.lastReply === 'string' ? payload.lastReply : '');
  if (source.trim() === '') {
    return failure('empty-context', 'No assistant reply to draft from.');
  }
  const seq = turnEnd !== undefined ? turnEnd.seq : 0;
  const cached = autoSuggestCache.get(sessionId);
  if (cached !== undefined && cached.seq === seq) {
    if (Date.now() - cached.time <= AUTO_SUGGEST_TTL_MS) {
      if (cached.state === 'ready') return { ok: true, value: { draft: cached.draft, lang, seq } };
      if (cached.state === 'pending' && cached.promise !== null) return cached.promise;
    }
    autoSuggestCache.delete(sessionId);   // expired or failed: draft again
  }
  const entry = { seq, state: 'pending', draft: '', time: Date.now(), promise: null };
  entry.promise = runAssist('suggest', { source, lang }).then((result) => {
    entry.state = result.ok ? 'ready' : 'failed';
    entry.draft = result.ok ? result.value.draft : '';
    entry.time = Date.now();
    entry.promise = null;
    debugLog(`suggest.auto ${entry.state} seq=${seq} in=${source.length}ch${result.ok ? ` out=${entry.draft.length}ch` : ''}`);
    return result.ok ? { ok: true, value: { draft: entry.draft, lang, seq } } : result;
  });
  autoSuggestCache.set(sessionId, entry);
  pruneAutoSuggestMaps();
  return entry.promise;
}

function resetAutoSuggestState() {
  autoSuggestTurnEnds.clear();
  autoSuggestCache.clear();
}

async function handleOptimize(payload) {
  if (!isRecord(payload) || typeof payload.prompt !== 'string') {
    return failure('empty-context', 'The composer is empty — write a draft prompt first.');
  }
  return runAssist('optimize', { source: payload.prompt, lang: payload.lang });
}

// ---- source control: grouped working-copy changes, partial commits ----
//
// v0.6 capability: the Client half renders a "资源控制" drawer next to the
// sidebar settings entry. This half owns every git invocation (execFile argv
// arrays, never a shell) plus the repository scan:
//   sc.repos         → repositories under workspace dirs + settings.sc.roots
//   sc.status        → `git status --porcelain=v1 -z` parsed into files[]
//   sc.diff          → `git diff HEAD -- <path>` (tracked) or a synthetic
//                      new-file diff (untracked), capped
//   sc.log           → recent commit subjects (style reference for the AI)
//   sc.commitMessage → runAssist('commit') over the selected diffs + history
//   sc.commit        → `git add -A -- <selected>` + `git commit -m msg -- <selected>`;
//                      the pathspec commit takes only those paths' worktree
//                      state, so unrelated staged changes stay staged
//   sc.push          → `git push` (never force; respects the branch upstream)
//   sc.pull          → `git pull --rebase --autostash` (v0.7.5 "更新代码")
//   sc.prisma        → `pnpm run prisma:generate` then `pnpm run prisma:push`
//                      over the scripts that exist in the repo's package.json
//                      (v0.7.5 "更新数据库"); repos without either script fail
//                      with code `no-prisma-scripts` so the client can skip

let workspaceRegistryService = null;

const SC_SCAN_DEPTH = 3;          // levels below each root
const SC_MAX_DIRS = 3000;         // directories visited per scan
const SC_MAX_REPOS = 60;
const SC_MAX_CLIENT_ROOTS = 4;    // live roots hinted by the client per request
const SC_MAX_FILES = 500;         // files reported per repository
const SC_DIFF_MAX_CHARS = 80000;  // diff text returned to the drawer
const SC_DIFF_FILE_MAX = 6000;    // per-file diff fed to the commit model
const SC_DIFF_TOTAL_MAX = 20000;  // total diff fed to the commit model
const SC_LOG_COUNT = 30;
const SC_MAX_SELECTED = 200;
const SC_PULL_TIMEOUT_MS = 300000;   // git pull --rebase --autostash (fetch + rebase)
const SC_PRISMA_TIMEOUT_MS = 600000; // prisma generate/push can run minutes in monorepos
const SC_PRISMA_SCRIPTS = ['prisma:generate', 'prisma:push'];
const SC_SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'venv', '.venv', '__pycache__', 'coverage', '.cache']);

function runGit(repo, args, options = {}) {
  return execFileAsync('git', ['-C', repo, ...args], {
    timeout: options.timeout ?? 15000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    encoding: 'utf8',
  });
}

function gitFailure(error, repo, label) {
  const stderr = String(error?.stderr ?? '').trim();
  const stdout = String(error?.stdout ?? '').trim();
  const tail = (stderr !== '' ? stderr : stdout).split('\n').slice(-8).join('\n').slice(0, 1500);
  return failure('git-error', `${label} failed in ${repo}: ${tail || String(error?.message ?? error)}`, {
    repo, label,
  });
}

/** Valid absolute directory that contains a .git entry (dir or worktree file). */
function requireScRepo(payload) {
  const candidate = isRecord(payload) && typeof payload.repo === 'string' ? payload.repo.trim() : '';
  if (candidate === '' || !isAbsolute(candidate)) return null;
  const repo = resolve(candidate);
  try {
    if (!statSync(repo).isDirectory()) return null;
    if (!existsSync(join(repo, '.git'))) return null;
  } catch { return null; }
  return repo;
}

/** A git pathspec: in-repo relative, forward slashes, no traversal tricks. */
function validateScFile(repo, filePath) {
  if (typeof filePath !== 'string' || filePath === '' || filePath.length > 512) return null;
  if (filePath.includes('\0') || filePath.startsWith('-')
    || /^[a-z]:/i.test(filePath) || filePath.startsWith('/') || filePath.startsWith('\\')) return null;
  const normalized = filePath.replace(/\\/g, '/');
  for (const part of normalized.split('/')) {
    if (part === '' || part === '.' || part === '..') return null;
  }
  const base = resolve(repo);
  const absolute = resolve(repo, normalized);
  if (absolute !== base && !absolute.startsWith(`${base}\\`) && !absolute.startsWith(`${base}/`)) return null;
  return normalized;
}

function collectScRoots(clientRoots = []) {
  const roots = new Map(); // lowercased absolute → original casing
  const add = (candidate) => {
    if (typeof candidate !== 'string' || candidate.trim() === '') return;
    if (!isAbsolute(candidate)) return; // hints must be absolute; registry/settings paths are too
    const absolute = resolve(candidate.trim());
    const key = absolute.toLowerCase();
    if (roots.has(key)) return;
    try {
      if (!statSync(absolute).isDirectory()) return;
    } catch { return; }
    roots.set(key, absolute);
  };
  // 1) live client hints (the workspace the user is actually looking at).
  //    v0.6.5: hints are now EXCLUSIVE of the durable registry. The registry
  //    lists EVERY workspace on this machine — other sessions' directories —
  //    so merging it while the user sits in one workspace showed that
  //    workspace's parent and siblings (m03593: reader workspace listed ai/,
  //    dsh-tools/, AICX-V3…). Consult it only when the client could not hint
  //    a root at all (host-only callers, headless probes).
  for (const hint of clientRoots.slice(0, SC_MAX_CLIENT_ROOTS)) add(hint);
  if (roots.size === 0) {
    try {
      const workspaces = workspaceRegistryService !== null
        && typeof workspaceRegistryService.list === 'function'
        ? workspaceRegistryService.list() : [];
      for (const workspace of Array.isArray(workspaces) ? workspaces : []) add(workspace?.path);
    } catch (error) {
      debugLog(`workspace registry unavailable: ${String(error?.message ?? error)}`);
    }
  }
  // 2) explicit settings roots (user-opted extras, always honored)
  for (const root of getSettings().sc.roots) add(root);
  return [...roots.values()];
}

async function handleScRepos(payload) {
  const clientRoots = Array.isArray(payload?.roots)
    ? payload.roots.filter((item) => typeof item === 'string' && item.trim() !== '').slice(0, SC_MAX_CLIENT_ROOTS)
    : [];
  const roots = collectScRoots(clientRoots);
  const repos = scanForRepos(roots);
  debugLog(`sc.repos roots=${roots.length} (${roots.join(' | ') || 'none'}) repos=${repos.length}`);
  return { ok: true, value: { roots, repos, truncated: repos.length >= SC_MAX_REPOS } };
}

function scanForRepos(roots) {
  const repos = [];
  const seen = new Set();
  const queue = roots.map((dir) => ({ dir, depth: 0 }));
  let visited = 0;
  while (queue.length > 0 && visited < SC_MAX_DIRS && repos.length < SC_MAX_REPOS) {
    const { dir, depth } = queue.shift();
    const key = dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    visited += 1;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch { continue; }
    let isRepo = false;
    const descend = [];
    for (const entry of entries) {
      if (entry.name === '.git') isRepo = true;
      else if (entry.isDirectory() && !entry.name.startsWith('.') && !SC_SKIP_DIRS.has(entry.name)) {
        descend.push(entry.name);
      }
    }
    if (isRepo) { repos.push(dir); continue; } // never descend into a repository
    if (depth >= SC_SCAN_DEPTH) continue;
    for (const name of descend) queue.push({ dir: join(dir, name), depth: depth + 1 });
  }
  repos.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  return repos.map((path) => ({ id: path, name: basename(path), path }));
}

/** Parse `git status --porcelain=v1 -z` output. */
export function parsePorcelain(raw) {
  const records = String(raw ?? '').split('\0');
  const files = [];
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (record.length < 4) continue;
    const xy = record.slice(0, 2);
    const path = record.slice(3);
    if (path === '') continue;
    if (xy === '!!') continue; // ignored entries (only with --ignored) — not working-copy changes
    let orig = null;
    if (xy[0] === 'R' || xy[0] === 'C') {
      orig = typeof records[i + 1] === 'string' && records[i + 1] !== '' ? records[i + 1] : null;
      i += 1; // the original path follows as its own NUL-terminated record
    }
    let status = 'M';
    if (xy === '??') status = 'A';
    else if (xy[0] === 'A' || xy[1] === 'A') status = 'A';
    else if (xy[0] === 'D' || xy[1] === 'D') status = 'D';
    else if (xy[0] === 'R' || xy[1] === 'R') status = 'R';
    files.push({ path, status, staged: xy[0] !== ' ' && xy !== '??' && xy !== '!!', orig });
  }
  files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  return files;
}

async function currentChanges(repo) {
  // -uall lists every untracked FILE instead of collapsing a whole untracked
  // directory into one "dir/" entry (v0.8.0). Collapsed entries could never
  // be diffed, reverted, or meaningfully committed one file at a time; the
  // SC_MAX_FILES display cap keeps huge untracked trees cheap on the client.
  const result = await runGit(repo, ['status', '--porcelain=v1', '-z', '-uall']);
  return parsePorcelain(result.stdout);
}

async function handleScStatus(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  let files;
  try {
    files = await currentChanges(repo);
  } catch (error) {
    return gitFailure(error, repo, 'git status');
  }
  const truncated = files.length > SC_MAX_FILES;
  let branch = '';
  try {
    branch = (await runGit(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim();
  } catch { /* unborn HEAD or similar */ }
  return { ok: true, value: { repo, branch, files: files.slice(0, SC_MAX_FILES), truncated } };
}

/** Untracked files have no HEAD diff — render a "+ every line" diff instead. */
export function syntheticNewFileDiff(repo, file) {
  try {
    const content = readFileSync(resolve(repo, file), 'utf8');
    if (content.includes('\u0000')) {
      return `diff --git a/${file} b/${file}\nnew file mode 100644\nBinary file\n`;
    }
    const lines = content.split('\n');
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const body = lines.map((line) => `+${line}`).join('\n');
    // v0.7.10: emit the standard new-file hunk header so downstream diff
    // views (side-by-side pairing, line numbers) behave exactly like a real
    // `git diff` for new files — previously the synthetic body had no @@,
    // which made pair-view clients stack every + line at the end.
    return `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${body}\n`;
  } catch {
    return `diff --git a/${file} b/${file}\nnew file mode 100644\n(file no longer exists)\n`;
  }
}

async function diffOneFile(repo, entry) {
  // Untracked paths have no HEAD diff — detect via the index, not status
  // flags, so stale callers still render a proper new-file diff.
  const tracked = (await runGit(repo, ['ls-files', '--', entry.path])).stdout.trim() !== '';
  if (!tracked) return syntheticNewFileDiff(repo, entry.path);
  const result = await runGit(repo, ['diff', 'HEAD', '--', entry.path], { timeout: 20000 });
  if (result.stdout.trim() === '' && entry.orig !== null) {
    const renamed = await runGit(repo, ['diff', 'HEAD', '--', entry.orig], { timeout: 20000 });
    return renamed.stdout;
  }
  return result.stdout;
}

async function handleScDiff(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  const file = validateScFile(repo, isRecord(payload) ? payload.file : null);
  if (file === null) return failure('bad-request', 'A valid in-repository file path is required.');
  const untracked = isRecord(payload) && payload.untracked === true;
  let text = '';
  if (untracked) {
    text = syntheticNewFileDiff(repo, file);
  } else {
    try {
      text = await diffOneFile(repo, { path: file, status: 'M', staged: false, orig: null });
    } catch (error) {
      return gitFailure(error, repo, 'git diff');
    }
  }
  if (text.length > SC_DIFF_MAX_CHARS) {
    text = `${text.slice(0, SC_DIFF_MAX_CHARS)}\n… (diff truncated)`;
  }
  return { ok: true, value: { repo, file, diff: text } };
}

// ---- v0.12.1: image previews for the Source Control drawer -----------------
// A changed picture has no readable diff ("Binary files differ"), so the
// drawer shows the picture itself: the working-copy bytes plus the HEAD
// version for a before/after pair when the file is tracked. The bytes travel
// base64 inside the normal RPC — the GUI's auth covers every plugin route,
// so a plain <img src> pointing at one would 401.
// Read per call so a settings change (or a test) applies without a reload.
const scImageMaxBytes = () => {
  const raw = Number(process.env.DSH_TOOLS_SC_IMAGE_MAX_BYTES);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 6 * 1024 * 1024;
};
const SC_IMAGE_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml', avif: 'image/avif',
};

/** Lower-cased extension → MIME for the formats the drawer can preview; null otherwise. */
export function imageMimeFor(file) {
  const dot = file.lastIndexOf('.');
  if (dot < 0 || dot < file.lastIndexOf('/')) return null;
  return SC_IMAGE_TYPES[file.slice(dot + 1).toLowerCase()] ?? null;
}

/** Pixel size read from the file header (no decoding); null when unknown (svg, avif, truncated). */
export function readImageSize(buf, mime) {
  try {
    if (mime === 'image/png' && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === 'image/gif' && buf.length >= 10 && buf.toString('latin1', 0, 3) === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (mime === 'image/bmp' && buf.length >= 26 && buf.toString('latin1', 0, 2) === 'BM') {
      return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
    }
    if (mime === 'image/x-icon' && buf.length >= 8 && buf.readUInt32LE(0) === 0x00010000) {
      return { width: buf[6] === 0 ? 256 : buf[6], height: buf[7] === 0 ? 256 : buf[7] };
    }
    if (mime === 'image/webp' && buf.length >= 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
      const kind = buf.toString('latin1', 12, 16);
      if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (kind === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
      if (kind === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    }
    if (mime === 'image/jpeg' && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      // Walk the marker segments up to SOFn (height precedes width there).
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) { offset += 1; continue; }
        const marker = buf[offset + 1];
        if (marker === 0xff) { offset += 1; continue; }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
        const size = buf.readUInt16BE(offset + 2);
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSof) return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        offset += 2 + size;
      }
    }
  } catch { /* truncated header → unknown */ }
  return null;
}

/** Base64 + size + pixel size for one preview side. `spec` null = working copy, else a `git show` spec. */
async function scImageVersion(repo, file, mime, spec) {
  let size;
  const maxBytes = scImageMaxBytes();
  if (spec === null) {
    const absolute = resolve(repo, file);
    try {
      size = statSync(absolute).size;
    } catch {
      return null;
    }
    if (size > maxBytes) return { tooLarge: true, size };
    const buffer = readFileSync(absolute);
    return { size, data: buffer.toString('base64'), ...readImageSize(buffer, mime) };
  }
  try {
    size = Number((await runGit(repo, ['cat-file', '-s', spec])).stdout.trim());
  } catch {
    return null; // no such version (new file)
  }
  if (!Number.isFinite(size)) return null;
  if (size > maxBytes) return { tooLarge: true, size };
  const result = await execFileAsync('git', ['-C', repo, 'show', spec], {
    timeout: 20000, maxBuffer: maxBytes + 1024 * 1024, windowsHide: true, encoding: 'buffer',
  });
  const buffer = result.stdout;
  return { size: buffer.length, data: buffer.toString('base64'), ...readImageSize(buffer, mime) };
}

async function handleScImage(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  const file = validateScFile(repo, isRecord(payload) ? payload.file : null);
  if (file === null) return failure('bad-request', 'A valid in-repository file path is required.');
  const mime = imageMimeFor(file);
  if (mime === null) return failure('not-image', `${file} is not a previewable image.`);
  const untracked = isRecord(payload) && payload.untracked === true;
  const deleted = isRecord(payload) && payload.deleted === true;
  const orig = isRecord(payload) && typeof payload.orig === 'string' && validateScFile(repo, payload.orig) !== null
    ? payload.orig : file;
  try {
    const current = deleted ? null : await scImageVersion(repo, file, mime, null);
    const head = untracked ? null : await scImageVersion(repo, file, mime, `HEAD:${orig}`);
    return { ok: true, value: { repo, file, mime, current, head } };
  } catch (error) {
    return gitFailure(error, repo, 'git show');
  }
}

async function handleScLog(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  try {
    const result = await runGit(repo, ['log', '-n', String(SC_LOG_COUNT), '--pretty=format:%s']);
    const subjects = result.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '');
    return { ok: true, value: { repo, subjects } };
  } catch (error) {
    const message = String(error?.stderr ?? error?.message ?? error);
    if (message.includes('does not have any commits yet')) {
      return { ok: true, value: { repo, subjects: [] } };
    }
    return gitFailure(error, repo, 'git log');
  }
}

/** Resolve the requested files against a fresh status snapshot. */
async function resolveSelection(repo, requested) {
  if (!Array.isArray(requested) || requested.length === 0) {
    return { error: failure('bad-request', 'Select at least one file first.') };
  }
  if (requested.length > SC_MAX_SELECTED) {
    return { error: failure('bad-request', `Too many files selected (max ${SC_MAX_SELECTED}).`) };
  }
  let changes;
  try {
    changes = await currentChanges(repo);
  } catch (error) {
    return { error: gitFailure(error, repo, 'git status') };
  }
  const byPath = new Map(changes.map((entry) => [entry.path, entry]));
  const selected = [];
  for (const candidate of requested) {
    const file = validateScFile(repo, candidate);
    if (file === null) return { error: failure('bad-request', `Invalid file path: ${String(candidate)}`) };
    const entry = byPath.get(file);
    if (entry === undefined) {
      return { error: failure('bad-request', `Not a current working-copy change: ${file}`) };
    }
    selected.push(entry);
  }
  return { selected };
}

async function handleScCommitMessage(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  const selection = await resolveSelection(repo, payload?.files);
  if (selection.error !== undefined) return selection.error;
  let subjects = [];
  try {
    const log = await runGit(repo, ['log', '-n', '20', '--pretty=format:%s']);
    subjects = log.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  } catch { /* empty repo → no style reference */ }
  const sections = [];
  if (subjects.length > 0) {
    sections.push(`## Recent commit subjects (style reference)\n${subjects.join('\n')}`);
  }
  const chunks = [];
  let budget = SC_DIFF_TOTAL_MAX;
  for (const entry of selection.selected) {
    if (budget <= 0) break;
    let diff = '';
    try {
      diff = await diffOneFile(repo, entry);
    } catch { diff = '(diff unavailable)'; }
    if (diff.length > SC_DIFF_FILE_MAX) diff = `${diff.slice(0, SC_DIFF_FILE_MAX)}\n… (truncated)`;
    const chunk = `### ${entry.path} (${entry.status})\n${diff}`.slice(0, SC_DIFF_FILE_MAX + 128);
    chunks.push(chunk);
    budget -= chunk.length;
  }
  sections.push(`## Changes to commit\n${chunks.join('\n\n')}`);
  return runAssist('commit', { source: sections.join('\n\n'), lang: payload?.lang });
}

async function handleScCommit(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  const message = typeof payload?.message === 'string' ? payload.message.trim() : '';
  if (message === '' || message.length > SC_COMMIT_MSG_MAX || /[\u0000-\u0008\u000b-\u001f]/.test(message)) {
    return failure('bad-request', `Commit message must be 1-${SC_COMMIT_MSG_MAX} characters (no control characters).`);
  }
  const selection = await resolveSelection(repo, payload?.files);
  if (selection.error !== undefined) return selection.error;
  const pathspecs = new Set();
  for (const entry of selection.selected) {
    pathspecs.add(entry.path);
    if (entry.orig !== null) pathspecs.add(entry.orig); // renames commit both sides
  }
  const paths = [...pathspecs];
  try {
    // Stage exactly the selected paths (covers additions, edits, deletions);
    // the pathspec commit below then takes just these paths' worktree state,
    // leaving anything else the user had staged still staged.
    await runGit(repo, ['add', '-A', '--', ...paths]);
    await runGit(repo, ['commit', '-m', message, '--', ...paths], { timeout: 30000 });
  } catch (error) {
    return gitFailure(error, repo, 'git commit');
  }
  let hash = '';
  try {
    hash = (await runGit(repo, ['rev-parse', '--short', 'HEAD'])).stdout.trim();
  } catch { /* hash is informational */ }
  debugLog(`sc.commit repo=${repo} files=${selection.selected.length} → ${hash}`);
  return { ok: true, value: { commit: hash, count: selection.selected.length } };
}

// v0.8 「撤销改动」— drop selected working-copy changes. Modified/deleted
// files (M/D, plus a rename's old side) are restored from HEAD into both
// index and worktree, so partial staging unwinds too; additions (A —
// untracked or staged) have no baseline to go back to and are removed
// outright, exactly as the user asked ("如果本身是新增，就直接删除").
// resolveSelection re-validates every path against a fresh status snapshot
// first, so a stale checkbox can never revert something that changed in
// between, and validateScFile's traversal rules apply as everywhere else.
async function handleScRevert(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  const selection = await resolveSelection(repo, payload?.files);
  if (selection.error !== undefined) return selection.error;
  const results = [];
  let restored = 0;
  let deleted = 0;
  let failed = 0;
  for (const entry of selection.selected) {
    const record = { path: entry.path, status: entry.status, action: '', ok: false, error: '' };
    try {
      if (entry.status === 'A') {
        if (entry.staged === true) {
          // Staged addition: drop from index + worktree in one step. (-f: the
          // worktree copy differs from the index entry we are removing.)
          await runGit(repo, ['rm', '-f', '--', entry.path]);
        } else {
          // Untracked: nothing in the index — a plain delete.
          rmSync(join(repo, entry.path), { force: true });
        }
        record.action = 'deleted';
        deleted += 1;
      } else if (entry.status === 'R' && entry.orig !== null) {
        // Staged rename: restore the old side, remove the new side.
        await runGit(repo, ['checkout', 'HEAD', '--', entry.orig]);
        if (entry.staged === true) await runGit(repo, ['rm', '-f', '--', entry.path]);
        else rmSync(join(repo, entry.path), { force: true });
        record.action = 'renamed-reverted';
        restored += 1;
      } else {
        // M / D (worktree or index): back to HEAD, index included.
        await runGit(repo, ['checkout', 'HEAD', '--', entry.path]);
        record.action = 'restored';
        restored += 1;
      }
      record.ok = true;
      removeEmptyDirs(repo, dirname(join(repo, entry.path)));
    } catch (error) {
      failed += 1;
      const tail = String(error?.stderr ?? '').trim() || String(error?.message ?? error);
      record.error = tail.split('\n').slice(-2).join(' ').slice(0, 300);
    }
    results.push(record);
  }
  debugLog(`sc.revert repo=${repo} files=${selection.selected.length} restored=${restored} deleted=${deleted} failed=${failed}`);
  if (failed > 0 && failed === selection.selected.length) {
    // Every file failed — report as a git-error failure (the client shows
    // per-file errors from results when only some failed).
    return gitFailure({ stderr: results[0]?.error ?? '' }, repo, 'git revert');
  }
  return { ok: true, value: { repo, results, restored, deleted, failed } };
}

/** Prune directories a deleted file left empty (never above the repo root). */
function removeEmptyDirs(repo, startDir) {
  const base = resolve(repo);
  let dir = resolve(startDir);
  while (dir !== base && (dir.startsWith(`${base}\\`) || dir.startsWith(`${base}/`))) {
    try { rmdirSync(dir); } catch { return; } // ENOTEMPTY/ENOENT/EBUSY → done
    dir = dirname(dir);
  }
}

async function handleScPush(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  try {
    const result = await runGit(repo, ['push'], { timeout: 120000 });
    const output = `${String(result.stdout ?? '')}\n${String(result.stderr ?? '')}`.trim();
    return { ok: true, value: { repo, output: output.split('\n').slice(-6).join('\n').slice(0, 1200) } };
  } catch (error) {
    return gitFailure(error, repo, 'git push');
  }
}

// v0.7.5 "更新代码" — one-button sync of a repository.
async function handleScPull(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  try {
    const result = await runGit(repo, ['pull', '--rebase', '--autostash'], { timeout: SC_PULL_TIMEOUT_MS });
    const output = `${String(result.stdout ?? '')}\n${String(result.stderr ?? '')}`.trim();
    debugLog(`sc.pull repo=${repo} ok`);
    return { ok: true, value: { repo, output: output.split('\n').slice(-6).join('\n').slice(0, 1200) } };
  } catch (error) {
    return gitFailure(error, repo, 'git pull');
  }
}

// v0.7.5 "更新数据库" — regenerate the Prisma client, then sync the schema.
//
// The script names are CONSTANTS (SC_PRISMA_SCRIPTS), never client input, so
// routing pnpm through cmd.exe below cannot inject anything: the repo only
// chooses WHERE its own package.json scripts run, not WHAT runs.
function repoPackageScripts(repo) {
  try {
    const parsed = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
    return isRecord(parsed?.scripts) ? parsed.scripts : {};
  } catch { return {}; }
}

/** stdout+stderr of a finished or FAILED child process (execFile rejections carry both), tail-capped. */
function tailProcessOutput(result, lines = 10, maxChars = 1500) {
  const text = `${String(result?.stdout ?? '')}\n${String(result?.stderr ?? '')}`.trim();
  return text.split('\n').slice(-lines).join('\n').slice(0, maxChars);
}

/** `pnpm run <script>` in cwd=repo with a fixed literal script name. */
function runPnpmScript(repo, script) {
  const options = {
    cwd: repo,
    timeout: SC_PRISMA_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    encoding: 'utf8',
  };
  // pnpm on Windows resolves to a .cmd shim, which CreateProcess cannot
  // execute directly (post CVE-2024-27980 Node even refuses it) — go through
  // cmd.exe with a literal command string.
  if (process.platform === 'win32') {
    return execFileAsync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `pnpm run ${script}`], options);
  }
  return execFileAsync('pnpm', ['run', script], options);
}

async function handleScPrisma(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  const scripts = repoPackageScripts(repo);
  const wanted = SC_PRISMA_SCRIPTS
    .filter((script) => typeof scripts[script] === 'string' && scripts[script].trim() !== '');
  if (wanted.length === 0) {
    // Distinct code so the client can render "skipped" instead of an error
    // when the top-bar button sweeps every repository in the workspace.
    return failure('no-prisma-scripts',
      `No ${SC_PRISMA_SCRIPTS.join(' / ')} scripts in ${repo} package.json.`, { repo });
  }
  const parts = [];
  for (const script of wanted) {
    try {
      const result = await runPnpmScript(repo, script);
      parts.push(`$ pnpm run ${script}\n${tailProcessOutput(result)}`);
    } catch (error) {
      debugLog(`sc.prisma repo=${repo} script=${script} failed: ${String(error?.message ?? error)}`);
      return failure('pnpm-error',
        `pnpm run ${script} failed in ${repo}: ${tailProcessOutput(error, 8, 1200) || String(error?.message ?? error)}`,
        { repo, script });
    }
  }
  debugLog(`sc.prisma repo=${repo} ran ${wanted.join(' + ')}`);
  const output = parts.join('\n').split('\n').slice(-12).join('\n').slice(0, 1600);
  return { ok: true, value: { repo, ran: wanted, output } };
}

// ---- v0.8.1 进程控制台: interactive sessions for pull / prisma ----
//
// The one-shot sc.pull / sc.prisma above are fire-and-forget: when Prisma asks
// for a data-loss confirmation it fails instantly (no TTY), and a rebase
// conflict dead-ends the same way — the user then has to open a terminal by
// hand. These sessions keep the child alive, stream its output incrementally
// (client polls sc.procOutput), forward typed lines to stdin, and can be
// killed from the panel, which is enough to resolve both situations in-app:
//   - prisma data-loss → the retry button reruns with --accept-data-loss
//   - rebase conflict  → sc.rebaseAbort backs out of the pull

const SC_PROC_MAX = 4;                 // concurrent interactive sessions
const SC_PROC_BUFFER_CAP = 200 * 1024; // rolling tail of output
const SC_PROC_GC_MS = 10 * 60 * 1000;  // forget finished sessions

const scProcSessions = new Map(); // sessionId -> session

function requireScSession(payload) {
  const id = isRecord(payload) && typeof payload.sessionId === 'string' ? payload.sessionId : '';
  return id !== '' && scProcSessions.has(id) ? id : null;
}

function scProcActiveCount() {
  let count = 0;
  for (const session of scProcSessions.values()) if (session.done !== true) count += 1;
  return count;
}

function appendScProcOutput(session, chunk) {
  session.output += String(chunk ?? '');
  if (session.output.length > SC_PROC_BUFFER_CAP) {
    session.output = session.output.slice(session.output.length - SC_PROC_BUFFER_CAP);
  }
}

/** Tree-kill: Windows children spawn cmd shims → pnpm → node chains. */
function killScProcTree(session, reason) {
  if (session.done === true || session.proc === null) return;
  const proc = session.proc;
  session.killReason = reason;
  try {
    if (process.platform === 'win32' && typeof proc.pid === 'number') {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch (error) {
    debugLog(`sc proc kill failed session=${session.id}: ${String(error?.message ?? error)}`);
  }
}

function startScProcSession(repo, kind, options = {}) {
  // build the command line
  let command;
  let file;
  let args;
  let timeoutMs;
  if (kind === 'pull') {
    command = 'git pull --rebase --autostash';
    file = 'git';
    args = ['-C', repo, 'pull', '--rebase', '--autostash'];
    timeoutMs = SC_PULL_TIMEOUT_MS;
  } else {
    // prisma: literal constant script names (SC_PRISMA_SCRIPTS) joined with
    // &&, same injection posture as runPnpmScript — the repo only chooses
    // where its own package.json scripts run, never what runs.
    const scripts = repoPackageScripts(repo);
    const wanted = SC_PRISMA_SCRIPTS
      .filter((script) => typeof scripts[script] === 'string' && scripts[script].trim() !== '');
    if (wanted.length === 0) {
      return failure('no-prisma-scripts',
        `No ${SC_PRISMA_SCRIPTS.join(' / ')} scripts in ${repo} package.json.`, { repo });
    }
    const segments = wanted.map((script) => (
      script === 'prisma:push' && options.acceptDataLoss === true
        ? 'pnpm run prisma:push -- --accept-data-loss'
        : `pnpm run ${script}`
    ));
    command = segments.join(' && ');
    timeoutMs = SC_PRISMA_TIMEOUT_MS;
    if (process.platform === 'win32') {
      // pnpm on Windows resolves to a .cmd shim, which CreateProcess cannot
      // execute directly — go through cmd.exe with a literal command string.
      file = process.env.ComSpec ?? 'cmd.exe';
      args = ['/d', '/s', '/c', command];
    } else {
      file = 'sh';
      args = ['-c', command];
    }
  }

  const session = {
    id: `proc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    repo, kind, command,
    proc: null,
    output: '',
    done: false,
    exitCode: null,
    error: null,
    killReason: null,
    startedAt: Date.now(),
    timeoutTimer: null,
  };
  try {
    session.proc = spawn(file, args, { cwd: repo, windowsHide: true });
  } catch (error) {
    return failure('spawn-error', `Failed to start "${command}": ${String(error?.message ?? error)}`, { repo, kind });
  }
  scProcSessions.set(session.id, session);
  debugLog(`sc.run session=${session.id} repo=${repo} kind=${kind} cmd=${command}`);
  session.proc.stdout?.on('data', (chunk) => appendScProcOutput(session, chunk));
  session.proc.stderr?.on('data', (chunk) => appendScProcOutput(session, chunk));
  session.proc.on('error', (error) => {
    session.error = String(error?.message ?? error);
    finishScProcSession(session, null);
  });
  session.proc.on('close', (code) => finishScProcSession(session, code));
  session.timeoutTimer = setTimeout(() => {
    if (session.done !== true) killScProcTree(session, 'timeout');
  }, timeoutMs);
  session.timeoutTimer.unref?.();
  return { ok: true, value: { sessionId: session.id, repo, kind, command } };
}

function finishScProcSession(session, exitCode) {
  if (session.done === true) return;
  session.done = true;
  session.exitCode = exitCode;
  session.proc = null;
  if (session.timeoutTimer !== null) clearTimeout(session.timeoutTimer);
  const gcTimer = setTimeout(() => scProcSessions.delete(session.id), SC_PROC_GC_MS);
  gcTimer.unref?.();
  debugLog(`sc proc session=${session.id} done exit=${exitCode} reason=${session.killReason ?? '-'}`);
}

async function handleScRun(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  const kind = isRecord(payload) && payload.kind === 'prisma' ? 'prisma' : 'pull';
  for (const session of scProcSessions.values()) {
    if (session.done !== true && session.repo === repo) {
      return failure('proc-busy', 'A command is already running in this repository.', { repo, sessionId: session.id });
    }
  }
  if (scProcActiveCount() >= SC_PROC_MAX) {
    return failure('proc-limit', `Too many running sessions (max ${SC_PROC_MAX}). Try again shortly.`);
  }
  const acceptDataLoss = isRecord(payload) && payload.acceptDataLoss === true;
  return startScProcSession(repo, kind, { acceptDataLoss });
}

function handleScProcOutput(payload) {
  const id = requireScSession(payload);
  if (id === null) return failure('bad-request', 'A valid sessionId is required.');
  const session = scProcSessions.get(id);
  const since = isRecord(payload) && Number.isInteger(payload.since) && payload.since >= 0
    ? Math.min(payload.since, session.output.length) : 0;
  return {
    ok: true,
    value: {
      sessionId: id,
      output: session.output.slice(since),
      total: session.output.length,
      done: session.done === true,
      exitCode: session.exitCode,
      error: session.error,
      killReason: session.killReason,
      kind: session.kind,
      command: session.command,
    },
  };
}

function handleScProcInput(payload) {
  const id = requireScSession(payload);
  if (id === null) return failure('bad-request', 'A valid sessionId is required.');
  const session = scProcSessions.get(id);
  if (session.done === true) return failure('proc-done', 'This command has already finished.');
  const line = isRecord(payload) && typeof payload.line === 'string' ? payload.line.slice(0, 1024) : '';
  if (line === '') return failure('bad-request', 'A non-empty line is required.');
  try {
    session.proc?.stdin?.write(`${line}\n`);
    return { ok: true, value: { sessionId: id } };
  } catch (error) {
    return failure('proc-input', `Failed to write to the process: ${String(error?.message ?? error)}`, { sessionId: id });
  }
}

function handleScProcKill(payload) {
  const id = requireScSession(payload);
  if (id === null) return failure('bad-request', 'A valid sessionId is required.');
  const session = scProcSessions.get(id);
  if (session.done !== true) killScProcTree(session, 'user');
  return { ok: true, value: { sessionId: id } };
}

async function handleScRebaseAbort(payload) {
  const repo = requireScRepo(payload);
  if (repo === null) return failure('bad-request', 'A valid absolute repository path is required.');
  try {
    const result = await runGit(repo, ['rebase', '--abort'], { timeout: 30000 });
    debugLog(`sc.rebaseAbort repo=${repo} ok`);
    return { ok: true, value: { repo, output: String(result.stdout ?? '').trim() } };
  } catch (error) {
    return gitFailure(error, repo, 'git rebase --abort');
  }
}

// ---- shared terminals: Host-owned PTYs that every Session can see ----
//
// A long-running process (pnpm dev, java -jar, git pull …) started in one
// Session's terminal is invisible to every other Session, so the user had to
// re-run it per Session or paste logs by hand. A shared terminal is allocated
// by this Host through the harness `subprocess` service
// (ctx.subprocess.spawnTerminal — the primitive under the official terminal
// controller) with NO Session owner: it lives until it exits, is closed, or
// the Host exits. Any AI Session drives it through the global
// shared_terminal_* tools (registerSharedTerminalTools); the person watches it
// in the 共享终端 sidebar tab or a popup window.
//
// Transcript: a small line-model VT interpreter turns the ConPTY stream into
// plain lines (CSI K/J/A/B/C/D/E/F/G/X/P/@ handled, other CSI/OSC/DCS
// skipped, cursor-column overwrite semantics for \r redraws, wide/combining
// glyph widths). Readers address LINES (sinceLine → toLine), so every Session
// and every window keeps its own cursor; the ring keeps ST_MAX_LINES /
// ST_MAX_CHARS.
//
// The registry rides on globalThis so a hot reload of this plugin adopts the
// running shells instead of killing them; teardown never terminates them.

const ST_REGISTRY_KEY = '__dshToolsSharedTerminals__';
const ST_MAX = 8;                         // retained terminals (running + exited)
const ST_MAX_LINES = 20000;               // transcript ring per terminal …
const ST_MAX_CHARS = 2 * 1024 * 1024;     // … and its character cap
const ST_EDIT_WINDOW = 64;                // recent lines a VT cursor may still redraw
const ST_READ_MAX_LINES = 400;            // one read returns at most …
const ST_READ_MAX_CHARS = 32 * 1024;      // … this many lines / characters
const ST_INPUT_MAX = 16384;
const ST_COLS = 200;
const ST_ROWS = 40;
const ST_GRACE_MS = 1500;
const ST_TERM_TYPE = 'xterm-256color';
const ST_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGKILL', 'SIGTSTP', 'SIGHUP'];
const ST_IDLE_MS = 400;                   // send: quiet period that ends a capture
const ST_MAX_WAIT_MS = 60000;
const ST_NAME_MAX = 40;
const ST_SEARCH_MATCHES = 2000;            // matches kept per terminal (newest kept)
const ST_SEARCH_MAX_MATCHES = 5000;        // … and the hard cap a caller may ask for
const ST_SEARCH_CONTEXT_MAX = 20;          // context lines around a match (tool only)
const ST_SEARCH_BLOCK_LINES = 2000;        // total context lines returned (tool only)
const ST_SEARCH_QUERY_MAX = 200;
const ST_SEARCH_TEXT_MAX = 240;            // characters of a matching line kept per match
// … and is abandoned after this many ms (overridable for tests only).
const ST_REGEX_TIMEOUT_MS = Number(process.env.DSH_TOOLS_ST_REGEX_TIMEOUT_MS) || 1500;

let subprocessService = null;

function stRegistry() {
  let reg = globalThis[ST_REGISTRY_KEY];
  if (reg === null || typeof reg !== 'object' || !(reg.terminals instanceof Map)) {
    reg = { terminals: new Map(), seq: 0 };
    globalThis[ST_REGISTRY_KEY] = reg;
  }
  // The newest module generation owns the pump code; listeners created by an
  // older generation keep calling reg.append / reg.noteExit.
  reg.append = stAppendOutput;
  reg.noteExit = stNoteExit;
  return reg;
}

function stFindOnPath(file) {
  const path = process.env.PATH ?? process.env.Path ?? '';
  for (const dir of path.split(';')) {
    const clean = dir.replace(/^"+|"+$/g, '').trim();
    if (clean === '') continue;
    const candidate = join(clean, file);
    try {
      if (!statSync(candidate).isDirectory()) return candidate;
    } catch { /* not here */ }
  }
  return null;
}

// Windows consoles decode RAW byte writes (pino/sonic-boom, cmd tools) with the
// console output code page — on a zh-CN machine that is 936, so UTF-8 `—` came
// out as `鈥?`. Switch the console to UTF-8 before the first prompt; Node's own
// WriteConsoleW path and PSReadLine are unaffected either way.
const ST_UTF8_SETUP = '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)';

/** Interactive shell for a new shared terminal: pwsh → Windows PowerShell → cmd on win32, $SHELL elsewhere. */
function stShell() {
  if (process.platform === 'win32') {
    const pwsh = stFindOnPath('pwsh.exe');
    if (pwsh !== null) return { path: pwsh, args: ['-NoLogo', '-NoExit', '-Command', ST_UTF8_SETUP], kind: 'pwsh' };
    const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      if (existsSync(powershell)) return { path: powershell, args: ['-NoLogo', '-NoExit', '-Command', ST_UTF8_SETUP], kind: 'powershell' };
    } catch { /* fall through */ }
    return { path: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/k', 'chcp', '65001>nul'], kind: 'cmd' };
  }
  return {
    path: process.env.SHELL || '/bin/sh',
    args: process.platform === 'darwin' ? ['-l', '-i'] : ['-i'],
    kind: 'posix',
  };
}

function stResolveCwd(cwd) {
  const text = typeof cwd === 'string' ? cwd.trim() : '';
  if (text !== '' && isAbsolute(text)) {
    try {
      if (statSync(text).isDirectory()) return resolve(text);
    } catch { /* fall through to home */ }
  }
  return homedir();
}

function stCleanName(name, fallback) {
  const text = typeof name === 'string' ? name.replace(/[\r\n\t]/g, ' ').trim().slice(0, ST_NAME_MAX) : '';
  return text === '' ? fallback : text;
}

function clampInt(value, min, max, fallback) {
  const n = typeof value === 'number' ? Math.trunc(value) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

async function handleStCreate(payload) {
  const reg = stRegistry();
  if (subprocessService === null || typeof subprocessService.spawnTerminal !== 'function') {
    return failure('st-unavailable', 'The Host subprocess service is not available, so shared terminals cannot be started.');
  }
  if (reg.terminals.size >= ST_MAX) {
    return failure('st-limit', `At most ${ST_MAX} shared terminals can be kept; close one first.`, { max: ST_MAX });
  }
  const p = isRecord(payload) ? payload : {};
  const shell = stShell();
  const cwd = stResolveCwd(p.cwd);
  let handle;
  try {
    handle = await subprocessService.spawnTerminal({
      argv: [shell.path, ...shell.args],
      cwd,
      // Tombstones: an explicit undefined removes the ambient entry (childEnv),
      // which is how ELECTRON_RUN_AS_NODE — set for the whole DSH Host — stops
      // turning Electron apps launched here into bare Node processes.
      env: { PAGER: 'cat', GIT_PAGER: 'cat', LESS: 'FRX', ELECTRON_RUN_AS_NODE: undefined },
      rows: ST_ROWS,
      cols: ST_COLS,
      terminalType: ST_TERM_TYPE,
      graceMs: ST_GRACE_MS,
    });
  } catch (error) {
    return failure('st-spawn', `Could not start ${shell.path}: ${String(error?.message ?? error)}`);
  }
  reg.seq += 1;
  const id = `T${reg.seq}`;
  const now = Date.now();
  const term = {
    id, name: stCleanName(p.name, id),
    cwd, shell, pid: handle.pid, cols: ST_COLS, rows: ST_ROWS, title: '',
    createdAt: now, lastActivityAt: now, rev: 0,
    lines: [''], startLine: 0, chars: 0,
    // Transcript model of the screen: `screenTop` is the transcript index of
    // screen row 1, so CUP / VPA sequences (PSReadLine redraws the input line
    // with `ESC[<row>;<col>H` on every keystroke) land on the right line.
    screenTop: 0, row: 0, col: 0,
    state: 'running', exitCode: null, exitSignal: null, exitAt: null, error: null,
    decoder: new StringDecoder('utf8'),
    vt: 'text', vtPrev: 'text', vtParams: '', vtInter: '',
    handle, unwatch: null,
  };
  reg.terminals.set(id, term);
  stWatch(term);
  debugLog(`st.create ${id} pid=${handle.pid} shell=${shell.path} cwd=${cwd}`);
  return { ok: true, value: { terminal: stSummary(term) } };
}

function stWatch(term) {
  const reg = stRegistry();
  const { output } = term.handle;
  const onData = (chunk) => {
    try {
      const text = term.decoder.write(chunk);
      if (text !== '') reg.append(term, text);
    } catch (error) { stSetError(term, error); }
  };
  const onEnd = () => {
    try {
      const tail = term.decoder.end();
      if (tail !== '') reg.append(term, tail);
    } catch { /* decoder already ended */ }
  };
  output.on('data', onData);
  output.once('end', onEnd);
  output.once('error', (error) => stSetError(term, error));
  term.unwatch = () => {
    output.off('data', onData);
    output.off('end', onEnd);
  };
  void Promise.resolve(term.handle.done).then(
    (outcome) => reg.noteExit(term, { exitCode: outcome?.exitCode ?? null, signal: outcome?.signal ?? null }),
    (error) => reg.noteExit(term, { exitCode: null, signal: null, error: String(error?.message ?? error) }),
  );
}

function stSetError(term, error) {
  term.error = String(error?.message ?? error);
  debugLog(`st.error ${term.id} ${term.error}`);
}

function stNoteExit(term, outcome) {
  if (term.state !== 'running') return;
  term.state = 'exited';
  term.exitCode = outcome?.exitCode ?? null;
  term.exitSignal = outcome?.signal ?? null;
  term.exitAt = Date.now();
  if (outcome?.error) term.error = String(outcome.error);
  // The final partial line becomes a readable line of its own.
  term.lines.push('');
  term.row = term.lines.length - 1;
  term.col = 0;
  stTrim(term);
  term.rev += 1;
  debugLog(`st.exit ${term.id} code=${term.exitCode} signal=${term.exitSignal ?? '-'}`);
}

function stSummary(term) {
  return {
    id: term.id, name: term.name, cwd: term.cwd, pid: term.pid, shell: basename(term.shell.path),
    cols: term.cols, rows: term.rows, title: term.title,
    state: term.state, exitCode: term.exitCode, exitSignal: term.exitSignal, error: term.error,
    createdAt: term.createdAt, lastActivityAt: term.lastActivityAt, exitAt: term.exitAt,
    startLine: term.startLine, endLine: term.startLine + term.lines.length, chars: term.chars, rev: term.rev,
  };
}

// ---- shared terminals: line-model VT interpreter ----
//
// The stream is a screen, not a transcript: progress bars rewrite the current
// line with \r and erase sequences, and the shell may move the cursor up to
// repaint a multi-line prompt. Modelling the screen as a list of lines with a
// (row, col) cursor — where \n only steps down while the cursor sits inside the
// repaint window and appends once it reaches the bottom — turns that into
// readable text while keeping the old lines.

function stCharWidth(ch) {
  const code = ch.codePointAt(0);
  if (code === 0x200b || code === 0x200c || code === 0x200d || code === 0xfe0f || code === 0xfe0e) return 0;
  if (code >= 0x300 && code <= 0x36f) return 0;   // combining marks merge into the previous glyph
  if (code === 0x1100 || (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f)
    || (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff)
    || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x1f300 && code <= 0x1f64f)
    || (code >= 0x1f900 && code <= 0x1f9ff) || (code >= 0x20000 && code <= 0x3fffd)) return 2;
  return 1;
}

function stDisplayWidth(line) {
  let width = 0;
  for (const ch of line) width += stCharWidth(ch);
  return width;
}

/**
 * First glyph at or after column `col`: { index, column }. A glyph straddling
 * `col` (its left cell is before col) is reported with its END column, so
 * callers can blank it whole — a terminal cannot keep half a wide glyph.
 */
function stCut(line, col) {
  let index = 0;
  let column = 0;
  for (const ch of line) {
    const width = stCharWidth(ch);
    if (column + width > col) {
      if (column < col) column += width;
      break;
    }
    column += width;
    index += 1;
  }
  return { index, column };
}

/** The part of `line` left of column `col`, padded so that it is exactly `col` cells wide. */
function stKeepBefore(line, col) {
  const kept = line.slice(0, stCut(line, col).index);
  return kept + ' '.repeat(Math.max(0, col - stDisplayWidth(kept)));
}

function stPut(term, ch) {
  const width = stCharWidth(ch);
  const line = term.lines[term.row] ?? '';
  const col = term.col;
  if (width === 0) {
    // Combining mark / ZWJ / variation selector: merge into the glyph before col.
    const cut = stCut(line, col);
    if (cut.index > 0) stSetLine(term, line.slice(0, cut.index) + ch + line.slice(cut.index));
    return;
  }
  const left = stKeepBefore(line, col);
  const right = stCut(line, col + width);
  stSetLine(term, left + ch + ' '.repeat(Math.max(0, right.column - col - width)) + line.slice(right.index));
  term.col = col + width;
}

function stSetLine(term, value) {
  term.chars += value.length - (term.lines[term.row] ?? '').length;
  term.lines[term.row] = value;
}

function stNewLine(term) {
  if (term.row < term.screenTop + term.rows - 1) {
    // Still inside the screen (or the cursor was moved up): only step down.
    term.row += 1;
    while (term.lines.length <= term.row) term.lines.push('');
  } else {
    term.lines.push('');                     // bottom row: the screen scrolls
    term.screenTop += 1;
    term.row = term.lines.length - 1;
  }
  term.col = 0;
  stTrim(term);
}

let stTrimSerial = 0;

function stTrim(term) {
  let dropped = 0;
  while (term.lines.length > ST_EDIT_WINDOW + 1 && (term.lines.length > ST_MAX_LINES || term.chars > ST_MAX_CHARS)) {
    term.chars -= term.lines[0].length;
    term.lines.shift();
    term.startLine += 1;
    dropped += 1;
  }
  if (dropped > 0) {
    term.row = Math.max(term.row - dropped, 0);
    term.screenTop = Math.max(term.screenTop - dropped, 0);
  }
  // chars drifts when erase sequences blank lines; recompute it now and then.
  if (dropped > 0 && (stTrimSerial += 1) % 500 === 0) {
    term.chars = term.lines.reduce((sum, line) => sum + line.length, 0);
  }
}

function stAppendOutput(term, text) {
  for (const ch of text) {
    if (term.vt !== 'text') { stVtControl(term, ch); continue; }
    if (ch === '\x1b') { term.vt = 'esc'; term.vtParams = ''; term.vtInter = ''; continue; }
    const code = ch.codePointAt(0);
    if (code === 10 || code === 11 || code === 12) { stNewLine(term); continue; }
    if (code === 13) { term.col = 0; continue; }
    if (code === 8) { term.col = Math.max(0, term.col - 1); continue; }
    if (code === 9) { do { stPut(term, ' '); } while (term.col % 8 !== 0); continue; }
    if (code < 0x20 || code === 0x7f) continue;
    stPut(term, ch);
  }
  term.lastActivityAt = Date.now();
  term.rev += 1;
}

function stVtControl(term, ch) {
  switch (term.vt) {
    case 'esc':
      if (ch === '[') { term.vt = 'csi'; term.vtParams = ''; term.vtInter = ''; return; }
      if (ch === ']') { term.vt = 'osc'; term.vtParams = ''; return; }
      if (ch === 'P' || ch === 'X' || ch === '^' || ch === '_') { term.vt = 'str'; term.vtParams = ''; return; }
      if (ch !== '\x1b') term.vt = 'text';    // ESC c/D/M/7/8/( ) … : ignored, back to text
      return;
    case 'csi': {
      const code = ch.charCodeAt(0);
      if (code >= 0x30 && code <= 0x3f) { if (term.vtParams.length < 32) term.vtParams += ch; return; }
      if (code >= 0x20 && code <= 0x2f) { if (term.vtInter.length < 8) term.vtInter += ch; return; }
      term.vt = 'text';
      if (code >= 0x40 && code <= 0x7e && term.vtInter === '') stVtExecute(term, ch, term.vtParams);
      return;
    }
    case 'osc': case 'str':
      if (ch === '\x07') { stVtString(term); return; }
      if (ch === '\x1b') { term.vtPrev = term.vt; term.vt = 'st-esc'; return; }
      if (term.vt === 'osc' && term.vtParams.length < 256) term.vtParams += ch;
      return;
    case 'st-esc':
      if (ch === '\\') { stVtString(term); return; }
      if (ch === '\x1b') return;             // still waiting for the terminator
      term.vt = term.vtPrev;
      if (term.vt === 'osc' && term.vtParams.length < 256) term.vtParams += ch;
      return;
    default:
      term.vt = 'text';
  }
}

function stVtString(term) {
  const params = term.vtParams;
  // Reached via BEL (still in "osc") or via ESC \ (waiting in "st-esc").
  const isTitle = term.vt === 'osc' || term.vtPrev === 'osc';
  term.vt = 'text';
  if (isTitle && (params.startsWith('0;') || params.startsWith('2;'))) {
    const title = params.slice(2).trim();
    if (title !== '') term.title = title.slice(0, 200);
  }
}

function stVtParams(raw, count, dflt) {
  const parts = raw.replace(/^[?<=>]/, '').split(';');
  const out = [];
  for (let i = 0; i < count; i++) {
    const n = Number.parseInt(parts[i] ?? '', 10);
    out.push(Number.isFinite(n) ? n : dflt);
  }
  return out;
}

/** Transcript index of 1-based screen row `screenRow`, padding the transcript when the row is below the text so far. */
function stRowOf(term, screenRow) {
  const clamped = Math.min(Math.max(1, screenRow), Math.max(1, term.rows));
  const index = term.screenTop + clamped - 1;
  while (term.lines.length <= index) term.lines.push('');
  return index;
}

function stVtExecute(term, final, raw) {
  const top = term.screenTop;
  const bottom = term.screenTop + Math.max(1, term.rows) - 1;
  const n = Math.max(1, stVtParams(raw, 1, 1)[0]);
  const line = () => term.lines[term.row] ?? '';
  switch (final) {
    case 'K': {
      const [mode] = stVtParams(raw, 1, 0);
      const current = line();
      if (mode === 1) { const cut = stCut(current, term.col); stSetLine(term, ' '.repeat(cut.column) + current.slice(cut.index)); }
      else if (mode === 2) stSetLine(term, '');
      else stSetLine(term, stKeepBefore(current, term.col));
      return;
    }
    case 'J': {
      const [mode] = stVtParams(raw, 1, 0);
      if (mode === 0) {
        stSetLine(term, stKeepBefore(line(), term.col));
        for (let r = term.row + 1; r <= bottom; r++) { term.chars -= (term.lines[r] ?? '').length; term.lines[r] = ''; }
      } else {
        // ED 2/3 "clear screen": keep the transcript, start a fresh page whose
        // row 1 is where the cursor will be homed to by the following CUP.
        if (line() !== '') stNewLine(term);
        term.screenTop = term.row;
      }
      return;
    }
    case 'A': term.row = Math.max(top, term.row - n); return;
    case 'B': term.row = stRowOf(term, term.row - term.screenTop + 1 + n); return;
    case 'C': term.col += n; return;
    case 'D': term.col = Math.max(0, term.col - n); return;
    case 'E': term.row = stRowOf(term, term.row - term.screenTop + 1 + n); term.col = 0; return;
    case 'F': term.row = Math.max(top, term.row - n); term.col = 0; return;
    case 'G': case '`': term.col = Math.max(0, n - 1); return;
    case 'H': case 'f': {   // CUP: absolute 1-based screen row;column
      const [screenRow, screenCol] = stVtParams(raw, 2, 1);
      term.row = stRowOf(term, screenRow);
      term.col = Math.max(0, Math.min(screenCol, Math.max(1, term.cols)) - 1);
      return;
    }
    case 'd': term.row = stRowOf(term, n); return;   // VPA: row only
    case 'X': {   // ECH: blank n cells from the cursor
      const current = line();
      const right = stCut(current, term.col + n);
      stSetLine(term, stKeepBefore(current, term.col) + ' '.repeat(Math.max(0, right.column - term.col)) + current.slice(right.index));
      return;
    }
    case 'P': {   // DCH: delete n cells
      const current = line();
      stSetLine(term, stKeepBefore(current, term.col) + current.slice(stCut(current, term.col + n).index));
      return;
    }
    case '@': {   // ICH: insert n blank cells
      const current = line();
      const cut = stCut(current, term.col);
      stSetLine(term, stKeepBefore(current, term.col) + ' '.repeat(n) + current.slice(cut.index));
      return;
    }
    default: return;   // m (colour), h/l (modes), r, S, T, L, M, n, s, u, t … ignored
  }
}

// ---- shared terminals: reads, input and control ----

/** Lines [sinceLine, end) bounded to the NEWEST maxLines / maxChars; `from` tells where the slice really starts. */
function stSlice(term, sinceLine, maxLines, maxChars) {
  const end = term.startLine + term.lines.length;
  const wanted = Number.isFinite(sinceLine) ? Math.trunc(sinceLine) - term.startLine : term.lines.length;
  let index = Math.min(Math.max(wanted, 0), term.lines.length);
  let used = 0;
  let count = 0;
  for (let i = term.lines.length - 1; i >= index; i--) {
    const cost = (term.lines[i]?.length ?? 0) + 1;
    if (count >= maxLines || used + cost > maxChars) break;
    used += cost;
    count += 1;
  }
  const startIndex = term.lines.length - count;
  return {
    from: term.startLine + startIndex,
    toLine: end,
    lines: term.lines.slice(startIndex),
    // Older lines existed but are not in the slice: either the ring already
    // dropped them (wanted < 0 with a non-zero startLine) or the budget cut them.
    truncated: (wanted < 0 && term.startLine > 0) || startIndex > index,
  };
}

function stKnownIds() {
  return [...stRegistry().terminals.keys()];
}

function stRequire(payload) {
  const id = isRecord(payload) && typeof payload.id === 'string' ? payload.id.trim() : '';
  return id === '' ? null : (stRegistry().terminals.get(id) ?? null);
}

const ST_NOT_FOUND = () => failure('st-not-found', 'A valid shared terminal id is required.', { known: stKnownIds() });

function handleStList() {
  const terminals = [...stRegistry().terminals.values()].map(stSummary);
  return { ok: true, value: { terminals, max: ST_MAX, available: subprocessService !== null } };
}

function handleStRename(payload) {
  const term = stRequire(payload);
  if (term === null) return ST_NOT_FOUND();
  term.name = stCleanName(payload.name, term.name);
  debugLog(`st.rename ${term.id} -> ${term.name}`);
  return { ok: true, value: { terminal: stSummary(term) } };
}

function handleStRead(payload) {
  const term = stRequire(payload);
  if (term === null) return ST_NOT_FOUND();
  const p = isRecord(payload) ? payload : {};
  const lines = clampInt(p.lines, 1, ST_MAX_LINES, ST_READ_MAX_LINES);
  const maxChars = clampInt(p.maxChars, 256, 4 * 1024 * 1024, ST_READ_MAX_CHARS);
  const end = term.startLine + term.lines.length;
  const since = Number.isFinite(p.sinceLine) ? Math.trunc(p.sinceLine) : end - lines;
  return { ok: true, value: { terminal: stSummary(term), ...stSlice(term, since, lines, maxChars) } };
}

function stMatch(term, sinceLine, until) {
  const text = stSlice(term, sinceLine, ST_MAX_LINES, ST_MAX_CHARS).lines.join('\n');
  return text.toLowerCase().includes(String(until).toLowerCase());
}

function stEscapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scan `lines` newest → oldest with a global regex until `limit` matches are
 * reached (whole lines at a time, so a line keeps all of its matches), then
 * return the newest `limit` in transcript order. Zero-length matches are
 * skipped (nothing to highlight) but never trap the scan.
 */
function stScanLines(lines, fromLine, re, limit) {
  const groups = [];   // matches of one line per entry, oldest line first
  let total = 0;
  let stopped = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const hits = [];
    re.lastIndex = 0;
    for (;;) {
      const m = re.exec(line);
      if (m === null) break;
      const length = m[0].length;
      if (length > 0) hits.push({ line: fromLine + i, col: m.index, length });
      re.lastIndex = m.index + (length > 0 ? length : 1);
      if (re.lastIndex > line.length) break;
    }
    total += hits.length;
    if (hits.length > 0) groups.unshift(hits);
    if (total >= limit) {
      stopped = i > 0;
      break;
    }
  }
  const all = groups.flat();
  return { matches: all.length > limit ? all.slice(-limit) : all, truncated: stopped || all.length > limit };
}

// Same scan as stScanLines, executed off the main thread for caller-supplied
// regular expressions: a pattern with catastrophic backtracking must never
// stall the Host: a watchdog on the main thread terminates the worker.
const ST_REGEX_WORKER_SOURCE = `
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
try {
  const { lines, fromLine, source, flags, limit } = workerData;
  const re = new RegExp(source, flags.includes('g') ? flags : flags + 'g');
  const groups = [];
  let total = 0;
  let stopped = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const hits = [];
    re.lastIndex = 0;
    for (;;) {
      const m = re.exec(line);
      if (m === null) break;
      const length = m[0].length;
      if (length > 0) hits.push({ line: fromLine + i, col: m.index, length });
      re.lastIndex = m.index + (length > 0 ? length : 1);
      if (re.lastIndex > line.length) break;
    }
    total += hits.length;
    if (hits.length > 0) groups.unshift(hits);
    if (total >= limit) {
      stopped = i > 0;
      break;
    }
  }
  const all = groups.flat();
  parentPort.postMessage({ ok: true, matches: all.length > limit ? all.slice(-limit) : all, truncated: stopped || all.length > limit });
} catch (error) {
  parentPort.postMessage({ ok: false, error: String(error && error.message ? error.message : error) });
}
`;

function stRegexScan(lines, fromLine, source, flags, limit) {
  return new Promise((resolve) => {
    let worker;
    try {
      worker = new Worker(ST_REGEX_WORKER_SOURCE, {
        eval: true,
        workerData: { lines, fromLine, source, flags, limit },
        timeout: ST_REGEX_TIMEOUT_MS,
      });
    } catch (error) {
      resolve({ ok: false, error: String(error?.message ?? error) });
      return;
    }
    let settled = false;
    let watchdog = null;
    const done = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      try { void worker.terminate(); } catch { /* already gone */ }
      resolve(value);
    };
    // The Worker `timeout` option only fires once the worker goes idle, so a
    // pattern stuck in catastrophic backtracking needs this watchdog:
    // terminate() interrupts even a busy worker.
    watchdog = setTimeout(() => done({ ok: false, error: 'regex worker timed out' }), ST_REGEX_TIMEOUT_MS);
    if (typeof watchdog.unref === 'function') watchdog.unref();
    worker.once('message', (message) => {
      if (isRecord(message) && message.ok === true && Array.isArray(message.matches)) {
        done({ ok: true, matches: message.matches, truncated: message.truncated === true });
      } else {
        done({ ok: false, error: String(message?.error ?? 'regex worker returned nothing') });
      }
    });
    worker.once('error', (error) => done({ ok: false, error: String(error?.message ?? error) }));
    worker.once('exit', () => done({ ok: false, error: 'regex worker timed out or exited early' }));
  });
}

// The matching line, trimmed to a window around the match when it is long.
// Returns the text plus the match's column inside that text.
function stMatchText(line, col, length) {
  if (line.length <= ST_SEARCH_TEXT_MAX) return { text: line, textCol: col };
  const start = Math.max(0, Math.min(col - 80, line.length - ST_SEARCH_TEXT_MAX));
  const end = Math.min(line.length, start + ST_SEARCH_TEXT_MAX);
  return { text: `…${line.slice(start, end)}${end < line.length ? '…' : ''}`, textCol: col - start + (start > 0 ? 1 : 0) };
}

/**
 * Search one retained transcript from `sinceLine` on. Literal queries scan
 * synchronously (an escaped literal is linear); regexes go through the worker.
 */
async function stSearchTerminal(term, { sinceLine, source, flags, regex, limit, context }) {
  const offset = Math.max(0, Math.min(sinceLine - term.startLine, term.lines.length));
  const lines = offset >= term.lines.length ? [] : term.lines.slice(offset);
  const fromLine = term.startLine + offset;
  let matches = [];
  let truncated = false;
  if (lines.length > 0) {
    if (regex) {
      const scanned = await stRegexScan(lines, fromLine, source, flags, limit);
      if (scanned.ok !== true) throw new Error(scanned.error);
      matches = scanned.matches;
      truncated = scanned.truncated;
    } else {
      const scanned = stScanLines(lines, fromLine, new RegExp(source, flags.includes('g') ? flags : flags + 'g'), limit);
      matches = scanned.matches;
      truncated = scanned.truncated;
    }
  }
  const endLine = term.startLine + term.lines.length;
  const blocks = [];
  if (context > 0 && matches.length > 0) {
    let block = null;
    let blockLines = 0;
    for (const match of matches) {
      const from = Math.max(fromLine, match.line - context);
      const to = Math.min(endLine, match.line + context + 1);
      if (block !== null && from <= block.to) {
        block.to = Math.max(block.to, to);
        continue;
      }
      if (blockLines + (to - from) > ST_SEARCH_BLOCK_LINES) {
        truncated = true;
        break;
      }
      block = { from, to };
      blocks.push(block);
      blockLines += to - from;
    }
  }
  return {
    id: term.id,
    name: term.name,
    state: term.state,
    fromLine,
    toLine: endLine,
    total: matches.length,
    truncated,
    matches: matches.map((match) => ({ ...match, ...stMatchText(lines[match.line - fromLine] ?? '', match.col, match.length) })),
    blocks: blocks.map((block) => ({ fromLine: block.from, toLine: block.to, lines: lines.slice(block.from - fromLine, block.to - fromLine) })),
  };
}

/**
 * st.search — find text in the retained transcript of one terminal (`id`) or
 * of every terminal. The panel's find bar and the all-terminals search call
 * this, as does the shared_terminal_search tool (which may also ask for
 * context lines).
 */
async function handleStSearch(payload) {
  const p = isRecord(payload) ? payload : {};
  const query = typeof p.query === 'string' ? p.query : '';
  if (query === '' || query.length > ST_SEARCH_QUERY_MAX) {
    return failure('st-bad-query', `query must be 1-${ST_SEARCH_QUERY_MAX} characters.`);
  }
  const regex = p.regex === true;
  const matchCase = p.matchCase === true;
  const context = clampInt(p.context, 0, ST_SEARCH_CONTEXT_MAX, 0);
  const limit = clampInt(p.maxMatches, 1, ST_SEARCH_MAX_MATCHES, ST_SEARCH_MATCHES);
  const flags = matchCase ? '' : 'i';
  let source = query;
  if (regex) {
    try {
      new RegExp(query, flags);
    } catch (error) {
      return failure('st-bad-query', `Invalid regular expression: ${error?.message ?? error}`);
    }
  } else {
    source = stEscapeRegExp(query);
  }
  const targets = [];
  if (typeof p.id === 'string' && p.id.trim() !== '') {
    const term = stRequire(p);
    if (term === null) return ST_NOT_FOUND();
    targets.push(term);
  } else {
    for (const term of stRegistry().terminals.values()) targets.push(term);
  }
  const sinceLine = Number.isFinite(p.sinceLine) ? Math.trunc(p.sinceLine) : 0;
  try {
    const results = [];
    for (const term of targets) {
      results.push(await stSearchTerminal(term, { sinceLine, source, flags, regex, limit, context }));
    }
    const total = results.reduce((sum, result) => sum + result.total, 0);
    return { ok: true, value: { query, regex, matchCase, total, results } };
  } catch (error) {
    return failure('st-search-failed', `Search failed: ${error?.message ?? error}`);
  }
}

function stSleep(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/**
 * Resolve once the shell prompt is back (the command finished), the terminal is
 * quiet (no output for idleMs after at least one new line), `until` matches, it
 * exits, or the deadline passes. `prompt` is the text of the prompt line the input
 * was typed on; a fresh line equal to it means the shell is ready again.
 */
async function stSettle(term, sinceLine, { waitMs, idleMs = ST_IDLE_MS, until = null, prompt = null }) {
  const budget = clampInt(waitMs, 0, ST_MAX_WAIT_MS, 8000);
  const started = Date.now();
  const deadline = started + budget;
  const startLines = term.lines.length;
  let lastRev = term.rev;
  let quietSince = started;
  let matched = false;
  let quiet = false;
  let promptSeen = false;
  for (;;) {
    if (term.state !== 'running') break;
    if (until !== null && stMatch(term, sinceLine, until)) { matched = true; break; }
    const now = Date.now();
    if (now >= deadline) break;
    await stSleep(Math.min(80, deadline - now));
    if (term.rev !== lastRev) { lastRev = term.rev; quietSince = Date.now(); }
    if (until === null) {
      const idle = Date.now() - quietSince;
      const grew = term.lines.length > startLines;
      if (prompt !== null && grew && (term.lines[term.lines.length - 1] ?? '').trimEnd() === prompt) promptSeen = true;
      // No prompt known (or none seen yet): fall back to "quiet after new output".
      if (prompt !== null && promptSeen && idle >= Math.min(idleMs, 150)) { quiet = true; break; }
      if ((prompt === null || grew) && idle >= idleMs && Date.now() - started >= 250) { quiet = true; break; }
    }
  }
  const timedOut = !matched && term.state === 'running' && !quiet;
  return { matched, timedOut, promptSeen };
}

/** Prompt text on the cursor line, when it looks like one (PS …>, …>, …$, …#). */
function stPromptText(term) {
  const line = (term.lines[Math.min(Math.max(0, term.row), term.lines.length - 1)] ?? '').trimEnd();
  if (line === '' || line.length > 200) return null;
  if (/^(PS .*|[^\n]*[\w)\]])\s*[>$#]$/.test(line) || line === '>' || /^[>$#]$/.test(line)) return line;
  return null;
}

function stCaptureValue(term, sinceLine, extra) {
  const slice = stSlice(term, sinceLine, ST_READ_MAX_LINES, ST_READ_MAX_CHARS);
  return {
    id: term.id, name: term.name, state: term.state, exitCode: term.exitCode,
    fromLine: slice.from, toLine: slice.toLine, truncated: slice.truncated,
    text: slice.lines.join('\n'),
    ...extra,
  };
}

async function handleStSend(payload) {
  const term = stRequire(payload);
  if (term === null) return ST_NOT_FOUND();
  if (term.state !== 'running') {
    return failure('st-exited', `Terminal ${term.id} has already exited (code ${term.exitCode ?? 'n/a'}); open a new one.`);
  }
  const p = isRecord(payload) ? payload : {};
  const input = typeof p.input === 'string' ? p.input.slice(0, ST_INPUT_MAX) : '';
  if (input === '') return failure('bad-request', 'A non-empty input is required.');
  const sinceLine = term.startLine + term.lines.length;
  const prompt = stPromptText(term);
  let captureFrom = sinceLine;
  let matchFrom = sinceLine;
  if (p.source === 'ai') {
    // Attribution marker: the person sees which Session drove the terminal. It
    // is spliced in ABOVE the cursor's line (not appended below it), so the
    // screen-row mapping stays valid and the shell's own echo of the command
    // lands on its prompt line right after the marker.
    captureFrom = stInsertMarker(term, `[AI ${String(p.label ?? 'session').slice(0, 16)}] ${input.trimEnd()}`);
    matchFrom = captureFrom + 1;
  }
  const text = p.enter === false || input.endsWith('\n') || input.endsWith('\r') ? input : `${input}\r`;
  try {
    await term.handle.write(text);
  } catch (error) {
    return failure('st-write', `Could not write to ${term.id}: ${String(error?.message ?? error)}`);
  }
  term.lastActivityAt = Date.now();
  if (p.wait === false) return { ok: true, value: { id: term.id, sinceLine: captureFrom, rev: term.rev } };
  const until = typeof p.until === 'string' && p.until.trim() !== '' ? p.until.trim() : null;
  // `until` is looked for after the marker (the marker echoes the input text).
  const { matched, timedOut, promptSeen } = await stSettle(term, until === null ? sinceLine : matchFrom, { waitMs: p.waitMs, until, prompt });
  return { ok: true, value: stCaptureValue(term, captureFrom, { matched, timedOut, promptSeen }) };
}

/** Splice an attribution line into the transcript above the cursor line. Returns that line's number. */
function stInsertMarker(term, text) {
  const index = Math.min(Math.max(0, term.row), term.lines.length);
  term.lines.splice(index, 0, text);
  term.chars += text.length;
  term.row = index + 1;
  if (term.screenTop >= index) term.screenTop += 1;
  term.lastActivityAt = Date.now();
  term.rev += 1;
  return term.startLine + index;
}

async function handleStWait(payload) {
  const term = stRequire(payload);
  if (term === null) return ST_NOT_FOUND();
  const p = isRecord(payload) ? payload : {};
  const end = term.startLine + term.lines.length;
  const sinceLine = Number.isFinite(p.sinceLine) ? Math.trunc(p.sinceLine) : Math.max(term.startLine, end - 50);
  const until = typeof p.until === 'string' && p.until.trim() !== '' ? p.until.trim() : null;
  const { matched, timedOut } = await stSettle(term, sinceLine, { waitMs: p.waitMs, until });
  return { ok: true, value: stCaptureValue(term, sinceLine, { matched, timedOut }) };
}

async function handleStSignal(payload) {
  const term = stRequire(payload);
  if (term === null) return ST_NOT_FOUND();
  if (term.state !== 'running') return failure('st-exited', `Terminal ${term.id} has already exited.`);
  const signal = typeof payload?.signal === 'string' ? payload.signal.toUpperCase() : 'SIGINT';
  if (!ST_SIGNALS.includes(signal)) return failure('bad-request', `signal must be one of ${ST_SIGNALS.join(', ')}.`);
  try {
    await term.handle.signalForeground(signal);
  } catch (error) {
    return failure('st-signal', String(error?.message ?? error));
  }
  debugLog(`st.signal ${term.id} ${signal}`);
  return { ok: true, value: { id: term.id, signal } };
}

async function handleStResize(payload) {
  const term = stRequire(payload);
  if (term === null) return ST_NOT_FOUND();
  const cols = clampInt(payload?.cols, 20, 500, term.cols);
  const rows = clampInt(payload?.rows, 5, 200, term.rows);
  if (term.state === 'running') {
    try {
      await term.handle.resize(cols, rows);
    } catch (error) {
      return failure('st-resize', String(error?.message ?? error));
    }
  }
  term.cols = cols;
  term.rows = rows;
  return { ok: true, value: { id: term.id, cols, rows } };
}

async function handleStClose(payload) {
  const term = stRequire(payload);
  if (term === null) return ST_NOT_FOUND();
  try {
    if (term.state === 'running') await term.handle.terminate();
  } catch (error) { stSetError(term, error); }
  try { term.unwatch?.(); } catch { /* already detached */ }
  stRegistry().terminals.delete(term.id);
  debugLog(`st.close ${term.id}`);
  return { ok: true, value: { id: term.id } };
}

// ---- shared terminals: global tools + system-prompt guidance ----

const SHARED_TERMINAL_GUIDANCE = [
  'Shared terminals (shared_terminal_* tools) are Host-owned interactive shells that no Session owns: every Session and the person (共享终端 tab / popup window) sees the same live terminal, and processes keep running when the Session that started them ends.',
  'Start long-running services (dev servers, watchers, java -jar, tunnels) in a shared terminal instead of run_in_background, then tell the user the terminal id/name so anyone can watch it. Anything that needs a tty (prompts, passwords, interactive menus) also belongs here.',
  'shared_terminal_send returns the output produced after your input (it waits for the shell to go quiet; waitMs/until tune that). For later output call shared_terminal_read with sinceLine = the toLine you received, or shared_terminal_wait until a pattern appears. Inputs you send are logged with your Session id in the transcript the user sees; never send secrets.',
  'To locate something in a long transcript, call shared_terminal_search (text or regular expression, every terminal when id is omitted) instead of paging through shared_terminal_read; it returns the matching lines with their line numbers, optionally with context lines.',
].join('\n');

function stToolText(value) {
  return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];
}

function stToolError(result) {
  const error = new Error(result.error.message);
  error.code = result.error.code;
  return error;
}

// Output schemas below use the first-party ValueSchemaSpec DSL (`required: true`
// per property, `type: 'json'` for any value); the harness `defineTool` compiles
// it to the strict JSON-schema subset the registry validates. Every object node
// declares `additionalProperties`, and keys that may be null stay `json`.
const ST_TERMINAL_SCHEMA = {
  type: 'object', additionalProperties: true,
  properties: {
    id: { type: 'string', required: true }, name: { type: 'string', required: true }, cwd: { type: 'string', required: true },
    shell: { type: 'string' }, state: { type: 'string', required: true }, exitCode: { type: 'json' },
    startLine: { type: 'integer', required: true }, endLine: { type: 'integer', required: true },
  },
};

const ST_OUTPUT_SCHEMA = {
  type: 'object', additionalProperties: true,
  properties: {
    id: { type: 'string', required: true }, name: { type: 'string', required: true }, state: { type: 'string', required: true },
    exitCode: { type: 'json' }, fromLine: { type: 'integer', required: true }, toLine: { type: 'integer', required: true },
    truncated: { type: 'boolean' }, matched: { type: 'boolean' }, timedOut: { type: 'boolean' }, promptSeen: { type: 'boolean' },
    text: { type: 'string', required: true },
  },
};
// v0.12.2: `textCol` used to sit in ST_OUTPUT_SCHEMA, so the registry rejected
// every shared_terminal_read / _send / _wait result with
// "invalid output: missing required property value.textCol" (the command had
// already been dispatched). It belongs to search matches only, and is optional
// there: stMakeMatch() adds it when the matched line had to be trimmed.

const ST_ID_SCHEMA = {
  type: 'object', additionalProperties: true,
  properties: { id: { type: 'string', required: true }, signal: { type: 'string' }, sinceLine: { type: 'integer' }, rev: { type: 'integer' } },
};

const ST_SEARCH_MATCH_SCHEMA = {
  type: 'object', additionalProperties: true,
  properties: {
    line: { type: 'integer', required: true }, col: { type: 'integer', required: true }, length: { type: 'integer', required: true },
    text: { type: 'string', required: true }, textCol: { type: 'integer' },
  },
};
const ST_SEARCH_BLOCK_SCHEMA = {
  type: 'object', additionalProperties: true,
  properties: {
    fromLine: { type: 'integer', required: true }, toLine: { type: 'integer', required: true },
    lines: { type: 'array', required: true, items: { type: 'string' } },
  },
};
const ST_SEARCH_RESULT_SCHEMA = {
  type: 'object', additionalProperties: true,
  properties: {
    id: { type: 'string', required: true }, name: { type: 'string', required: true }, state: { type: 'string', required: true },
    fromLine: { type: 'integer', required: true }, toLine: { type: 'integer', required: true },
    total: { type: 'integer', required: true }, truncated: { type: 'boolean', required: true },
    matches: { type: 'array', required: true, items: ST_SEARCH_MATCH_SCHEMA },
    blocks: { type: 'array', required: true, items: ST_SEARCH_BLOCK_SCHEMA },
  },
};
const ST_SEARCH_SCHEMA = {
  type: 'object', additionalProperties: true,
  properties: {
    query: { type: 'string', required: true }, regex: { type: 'boolean', required: true }, matchCase: { type: 'boolean', required: true },
    total: { type: 'integer', required: true },
    results: { type: 'array', required: true, items: ST_SEARCH_RESULT_SCHEMA },
  },
};

/**
 * Resolve the harness `defineTool` helper. This plugin lives outside the
 * profile's node_modules (link: junction), so a bare `import('@deepseek-ai/dsh-tools')`
 * cannot resolve from this file; the harness copy is addressed by path instead
 * (same file URL the Host itself loaded, so it is the same module instance).
 */
async function stLoadDefineTool(log) {
  const entry = 'dsh-tools/lib/index.js';
  const candidates = [];
  const installDir = process.env.DSH_INSTALL_DIR;
  if (installDir) candidates.push(join(installDir, entry));
  if (process.execPath) {
    candidates.push(join(dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', entry));
  }
  for (const candidate of candidates) {
    try {
      if (!existsSync(candidate)) continue;
      const mod = await import(pathToFileURL(candidate).href);
      if (typeof mod?.defineTool === 'function') return { defineTool: mod.defineTool, from: candidate };
    } catch (error) {
      debugLog(`st.tools: defineTool import from ${candidate} failed: ${error?.message ?? error}`);
    }
  }
  try {
    const mod = await import('@deepseek-ai/dsh-tools');
    if (typeof mod?.defineTool === 'function') return { defineTool: mod.defineTool, from: '@deepseek-ai/dsh-tools' };
  } catch (error) {
    log(`[dsh-tools] @deepseek-ai/dsh-tools not importable by name: ${error?.message ?? error}`, 'warn');
  }
  return null;
}

// Registration diagnostics for the shared_terminal_* tools (surfaced by `dev.tools`).
const stToolsStatus = { state: 'pending', names: [], error: null, startedAt: null, finishedAt: null, defineTool: 'plain' };

async function registerSharedTerminalTools(serviceCtx, log) {
  stToolsStatus.state = 'registering';
  stToolsStatus.startedAt = new Date().toISOString();
  stToolsStatus.error = null;
  stToolsStatus.names = [];
  debugLog('st.tools: tools fiber running, registering shared_terminal_* tools');
  let defineTool = (options) => options;   // fallback: the runtime registry validates the shape itself
  const loaded = await stLoadDefineTool(log);
  if (loaded) {
    defineTool = loaded.defineTool;
    stToolsStatus.defineTool = 'runtime';
    stToolsStatus.defineToolFrom = loaded.from;
    debugLog(`st.tools: defineTool from ${loaded.from}`);
  } else {
    stToolsStatus.defineTool = 'plain';
    log('[dsh-tools] harness defineTool not found, registering plain tool definitions', 'warn');
    debugLog('st.tools: harness defineTool not found, plain definitions');
  }
  const str = (description) => ({ type: 'string', description });
  const reqStr = (description) => ({ type: 'string', required: true, description });
  const int = (description) => ({ type: 'integer', description });
  const idParam = reqStr('Shared terminal id, e.g. "T1" (see shared_terminal_list).');
  const render = (_args, value) => stToolText(value);
  const present = (title, kind) => () => ({ card: 'generic', title, kind });
  const sessionLabel = (exec) => String(exec?.agent?.id ?? 'session').replace(/^session-/, '').slice(0, 8);
  const disposers = [];
  const register = (definition) => {
    try {
      disposers.push(serviceCtx.tools.register(defineTool(definition)));
      stToolsStatus.names.push(definition.name);
    } catch (error) {
      stToolsStatus.error = `${definition.name}: ${error?.stack ?? error}`;
      debugLog(`st.tools: register(${definition.name}) FAILED: ${error?.message ?? error}`);
      throw error;
    }
  };

  if (serviceCtx.systemPrompt && typeof serviceCtx.systemPrompt.section === 'function') {
    serviceCtx.systemPrompt.section({ name: 'tool:shared-terminal', order: 110, text: SHARED_TERMINAL_GUIDANCE });
  }

  register({
    name: 'shared_terminal_list',
    description: 'List the shared terminals (Host-owned shells every Session can use): id, name, cwd, running/exited.',
    parameters: {},
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { terminals: { type: 'array', required: true, items: ST_TERMINAL_SCHEMA } } },
      render,
    },
    isConcurrencySafe: () => true,
    presentCall: present('List shared terminals', 'read'),
    async execute() {
      return { terminals: handleStList().value.terminals };
    },
  });

  register({
    name: 'shared_terminal_open',
    description: 'Open a new shared terminal (interactive shell that lives until closed or the Host exits). Prefer it over run_in_background for dev servers and other long-running processes; tell the user the returned id/name.',
    parameters: {
      name: str(`Short label (default T<n>), e.g. "aicx-dev". Max ${ST_NAME_MAX} chars.`),
      cwd: str('Absolute working directory for the shell (default: the user\'s home directory).'),
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { terminal: ST_TERMINAL_SCHEMA, hint: { type: 'string', required: true } } }, render },
    presentCall: (args) => ({ card: 'generic', title: `Open shared terminal ${typeof args?.name === 'string' ? args.name : ''}`.trim(), kind: 'write' }),
    async execute(args) {
      const result = await handleStCreate({ name: args.name, cwd: args.cwd });
      if (result.ok !== true) throw stToolError(result);
      const { id } = result.value.terminal;
      return {
        terminal: result.value.terminal,
        hint: `Use shared_terminal_send { id: "${id}", input: "<command>" } to run commands (it returns the new output), shared_terminal_read { id, sinceLine } for later output, shared_terminal_signal for Ctrl+C, shared_terminal_close to end it.`,
      };
    },
  });

  register({
    name: 'shared_terminal_read',
    description: 'Read the plain-text transcript of a shared terminal: the newest lines, or everything after sinceLine. Returns fromLine/toLine — pass toLine back as sinceLine to fetch only newer output.',
    parameters: {
      id: idParam,
      lines: int(`Number of newest lines to return when sinceLine is absent (default ${ST_READ_MAX_LINES}, max ${ST_MAX_LINES}).`),
      sinceLine: int('Return lines from this index (the toLine of an earlier read) instead of the newest lines. Subtract a few (e.g. toLine - 10) when the program rewrites its last line in place (progress bars, spinners).'),
    },
    output: { schema: ST_OUTPUT_SCHEMA, render },
    isConcurrencySafe: () => true,
    presentCall: (args) => ({ card: 'generic', title: `Read shared terminal ${typeof args?.id === 'string' ? args.id : ''}`.trim(), kind: 'read' }),
    async execute(args) {
      const result = handleStRead(args);
      if (result.ok !== true) throw stToolError(result);
      const { id, name, state, exitCode } = result.value.terminal;
      return { id, name, state, exitCode, fromLine: result.value.from, toLine: result.value.toLine, truncated: result.value.truncated, matched: false, timedOut: false, text: result.value.lines.join('\n') };
    },
  });

  register({
    name: 'shared_terminal_send',
    description: 'Type input into a shared terminal (a trailing Enter is added unless the input ends with a newline) and return the output it produced. Returns once the shell prompt is back (promptSeen: true — the command finished), the output goes quiet, or waitMs passes; use until to return as soon as a marker appears (e.g. "Local:" or "BUILD SUCCESS") — the marker must not occur in the command itself.',
    parameters: {
      id: idParam,
      input: reqStr('Text to type, e.g. "pnpm dev". Multi-line input is allowed; it is logged with your Session id in the transcript the user sees.'),
      waitMs: int(`Max wait for output after the input, 0-${ST_MAX_WAIT_MS} (default 8000). The call returns earlier once the shell is quiet.`),
      until: str('Return as soon as output after the input contains this text (case-insensitive).'),
    },
    output: { schema: ST_OUTPUT_SCHEMA, render },
    presentCall: (args) => ({ card: 'generic', title: `Send to shared terminal ${typeof args?.id === 'string' ? args.id : ''}: ${typeof args?.input === 'string' ? args.input.slice(0, 80) : ''}`, kind: 'write' }),
    async execute(args, exec) {
      const result = await handleStSend({ id: args.id, input: args.input, waitMs: args.waitMs, until: args.until, source: 'ai', label: sessionLabel(exec) });
      if (result.ok !== true) throw stToolError(result);
      return result.value;
    },
  });

  register({
    name: 'shared_terminal_search',
    description: 'Search the retained transcript of a shared terminal (up to 20000 lines) for text or a regular expression and get the matching lines with their line numbers, instead of paging through shared_terminal_read. Searches every terminal when id is omitted.',
    parameters: {
      id: str('Shared terminal id, e.g. "T1". Omit to search every terminal (see shared_terminal_list).'),
      query: reqStr('Text to find (case-insensitive by default) — a JavaScript regular expression when regex is true.'),
      regex: { type: 'boolean', description: 'Treat query as a regular expression (default false).' },
      matchCase: { type: 'boolean', description: 'Match case exactly (default false).' },
      context: int(`Lines of context to include around each match, 0-${ST_SEARCH_CONTEXT_MAX} (default 0). Fills the blocks field.`),
      maxMatches: int(`Matches to return per terminal; the newest are kept, 1-${ST_SEARCH_MAX_MATCHES} (default ${ST_SEARCH_MATCHES}).`),
    },
    output: { schema: ST_SEARCH_SCHEMA, render },
    isConcurrencySafe: () => true,
    presentCall: (args) => ({ card: 'generic', title: `Search shared terminal ${typeof args?.id === 'string' ? args.id : 'all'}: ${typeof args?.query === 'string' ? args.query.slice(0, 60) : ''}`, kind: 'read' }),
    async execute(args) {
      const result = await handleStSearch(args);
      if (result.ok !== true) throw stToolError(result);
      return result.value;
    },
  });

  register({
    name: 'shared_terminal_wait',
    description: 'Wait until a shared terminal prints text matching `until` (case-insensitive), exits, or waitMs passes; returns the output seen meanwhile. Use it to follow a dev server until it is ready.',
    parameters: {
      id: idParam,
      until: reqStr('Text to wait for, e.g. "Local:" or "Listening on".'),
      waitMs: int(`Max wait 0-${ST_MAX_WAIT_MS} (default 30000).`),
      sinceLine: int('Only look at output after this line index (default: the last 50 lines).'),
    },
    output: { schema: ST_OUTPUT_SCHEMA, render },
    presentCall: (args) => ({ card: 'generic', title: `Wait on shared terminal ${typeof args?.id === 'string' ? args.id : ''}`, kind: 'read' }),
    async execute(args) {
      const result = await handleStWait({ id: args.id, until: args.until, waitMs: args.waitMs, sinceLine: args.sinceLine });
      if (result.ok !== true) throw stToolError(result);
      return result.value;
    },
  });

  register({
    name: 'shared_terminal_signal',
    description: 'Send a signal to the foreground process of a shared terminal — SIGINT (default) is Ctrl+C.',
    parameters: {
      id: idParam,
      signal: str(`One of ${ST_SIGNALS.join(', ')} (default SIGINT; SIGTSTP/SIGHUP are not available on Windows).`),
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { id: { type: 'string', required: true }, signal: { type: 'string', required: true } } }, render },
    presentCall: (args) => ({ card: 'generic', title: `${typeof args?.signal === 'string' ? args.signal : 'SIGINT'} shared terminal ${typeof args?.id === 'string' ? args.id : ''}`, kind: 'write' }),
    async execute(args) {
      const result = await handleStSignal({ id: args.id, signal: args.signal });
      if (result.ok !== true) throw stToolError(result);
      return result.value;
    },
  });

  register({
    name: 'shared_terminal_close',
    description: 'Close a shared terminal (terminates its shell and everything running in it) and drop its transcript.',
    parameters: { id: idParam },
    output: { schema: ST_ID_SCHEMA, render },
    presentCall: (args) => ({ card: 'generic', title: `Close shared terminal ${typeof args?.id === 'string' ? args.id : ''}`, kind: 'write' }),
    async execute(args) {
      const result = await handleStClose({ id: args.id });
      if (result.ok !== true) throw stToolError(result);
      return result.value;
    },
  });

  stToolsStatus.state = 'ready';
  stToolsStatus.finishedAt = new Date().toISOString();
  debugLog(`st.tools: registered ${stToolsStatus.names.join(', ')}`);

  return () => { for (const dispose of disposers.splice(0)) { try { dispose(); } catch { /* already gone */ } } };
}

/**
 * Register the shared_terminal_* tools. The tools service is optional: this
 * Host half must keep loading (RPC legs, 资源控制, settings) when the harness
 * build has no `tools` service, so registration rides its own inject fiber.
 */
function captureToolServices(ctx, log) {
  let disposed = false;
  let stopTools = null;
  try {
    if (typeof ctx?.inject !== 'function') return () => {};
    // Named function (fn.name = 'tools') so the child fiber gets a unique
    // plugin name inside the group, like captureService below.
    const applyTools = { tools: (serviceCtx) => {
      debugLog('st.tools: tools + systemPrompt services injected, fiber callback running');
      registerSharedTerminalTools(serviceCtx, log)
        .then((dispose) => { if (disposed) dispose(); else stopTools = dispose; })
        .catch((error) => {
          const message = `${error?.message ?? error}`;
          stToolsStatus.state = 'error';
          stToolsStatus.error = message;
          debugLog(`st.tools: NOT registered: ${error?.stack ?? error}`);
          log(`[dsh-tools] shared terminal tools not registered: ${message}`, 'warn');
        });
      return () => { stopTools?.(); stopTools = null; };
    } }.tools;
    const fiber = ctx.inject(['tools', 'systemPrompt'], applyTools);
    debugLog('st.tools: inject fiber created (waiting for tools + systemPrompt)');
    return () => {
      disposed = true;
      try { fiber?.dispose(); } catch { /* already disposed */ }
      stopTools?.();
      stopTools = null;
    };
  } catch (error) {
    stToolsStatus.state = 'error';
    stToolsStatus.error = `fiber: ${error?.message ?? error}`;
    debugLog(`st.tools: tools fiber not started: ${error?.stack ?? error}`);
    log(`[dsh-tools] tools fiber not started: ${error?.message ?? error}`, 'warn');
    return () => {};
  }
}

// ---- shared terminals: built-in skill (skills/shared-terminal/SKILL.md) ----
//
// The tools alone are not enough: sessions kept starting private dev servers
// because nothing told them the shared terminal is the place for long-running
// processes. A runtime skill ships the workflow (list → reuse/open → send with
// `until` → read by cursor → restart in place) the same way the first-party
// skill bundles register theirs, so it shows up in 技能 and in the model's
// skill catalog of every Session.

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const ST_SKILL_NAME = 'shared-terminal';
const ST_SKILL_DIR = join(MODULE_DIR, 'skills', ST_SKILL_NAME);
const stSkillStatus = { state: 'pending', name: ST_SKILL_NAME, error: null };

/** Minimal YAML front-matter reader (flat `key: value`, optional quotes). */
function stParseFrontMatter(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(markdown);
  if (match === null) return { meta: {}, body: markdown.trim() };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const index = line.indexOf(':');
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    if (key !== '') meta[key] = value;
  }
  return { meta, body: match[2].trim() };
}

export function stSkillDefinition(markdown = readFileSync(join(ST_SKILL_DIR, 'SKILL.md'), 'utf8')) {
  const { meta, body } = stParseFrontMatter(markdown);
  return {
    name: meta.name || ST_SKILL_NAME,
    description: meta.description || 'Run long-running processes in a shared terminal that every Session and the user can see.',
    ...(meta.whenToUse ? { whenToUse: meta.whenToUse } : {}),
    content: body,
    source: 'runtime',
    resourceBase: { kind: 'directory', path: ST_SKILL_DIR },
  };
}

function captureSkills(ctx, log) {
  try {
    if (typeof ctx?.inject !== 'function') { stSkillStatus.state = 'unavailable'; return () => {}; }
    const applySkills = { skills: (serviceCtx) => {
      try {
        const definition = stSkillDefinition();
        const dispose = serviceCtx.skills.register(definition);
        stSkillStatus.state = 'ready';
        stSkillStatus.name = definition.name;
        stSkillStatus.error = null;
        debugLog(`st.skill: registered ${definition.name} (${definition.content.length} chars)`);
        return () => { try { dispose?.(); } catch { /* already unregistered */ } };
      } catch (error) {
        stSkillStatus.state = 'error';
        stSkillStatus.error = String(error?.stack ?? error);
        debugLog(`st.skill: NOT registered: ${error?.stack ?? error}`);
        log(`[dsh-tools] shared-terminal skill not registered: ${error?.message ?? error}`, 'warn');
        return () => {};
      }
    } }.skills;
    const fiber = ctx.inject(['skills'], applySkills);
    return () => { try { fiber?.dispose(); } catch { /* already disposed */ } };
  } catch (error) {
    stSkillStatus.state = 'error';
    stSkillStatus.error = `fiber: ${error?.message ?? error}`;
    log(`[dsh-tools] skills fiber not started: ${error?.message ?? error}`, 'warn');
    return () => {};
  }
}

// ---- usage: per-day token usage aggregation (sidebar "today" widget) ----
//
// Semantics mirror dsh-token-meter's `tokenUsage` projection (stateVersion 2)
// exactly — same usageOf extraction (assistant/message data.usage, else the
// last 'usage' chunk embedded in the event's stream), same addReplacing
// settlement over (turn, step), same llm/retry-started slot closing — with one
// extension: buckets are attributed to the LOCAL DAY of the committing event,
// so the fold answers "how much did today cost" without loading Session
// objects or touching projection registries. Data comes from the sessionQuery
// service (listSessions + readSession), which validates and clones every log;
// the per-session fold state is kept incrementally so unchanged prefix work
// is never redone, and the whole rescan is rate-limited by USAGE_FRESH_MS.

export const USAGE_KEEP_DAYS = 14;

function createUsageDay() {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, requests: 0 };
}

export function createUsageState() {
  // seen: number of events already folded (incremental checkpoint).
  // days: Map<local 'YYYY-MM-DD', day buckets>. last: open replacement slot.
  return { seen: 0, days: new Map(), last: null };
}

/** Local-calendar day key ('2026-11-23'); zero-padded so keys sort by date. */
export function usageDayKey(time, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone,
  });
  return formatter.format(new Date(time));
}

function systemTimeZone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof tz === 'string' && tz !== '' ? tz : undefined;
  } catch { return undefined; }
}

/** Last 'usage' chunk of an assistant stream, mirroring lastAssistantStreamChunk(stream, 'usage'). */
export function lastUsageChunk(stream) {
  if (!Array.isArray(stream)) return undefined;
  for (let i = stream.length - 1; i >= 0; i -= 1) {
    const chunk = stream[i];
    if (chunk !== null && typeof chunk === 'object' && chunk.type === 'usage') return chunk.usage;
  }
  return undefined;
}

/** The usage one durable Assistant settlement reports, if any (token-meter's usageOf). */
export function usageOfEvent(event) {
  const data = event?.data;
  if (typeof data !== 'object' || data === null) return undefined;
  if (event.type === 'assistant/message' && data.usage !== undefined) return data.usage;
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined;
  return lastUsageChunk(data.stream);
}

function bucketsFromUsage(usage) {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.cacheWriteTokens ?? 0,
  };
}

function usageBucketsEqual(left, right) {
  return left.inputTokens === right.inputTokens
    && left.outputTokens === right.outputTokens
    && left.cacheReadTokens === right.cacheReadTokens
    && left.cacheWriteTokens === right.cacheWriteTokens;
}

function isFiniteBucketNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function usageSampleIsPlausible(usage) {
  return usage !== null && typeof usage === 'object'
    && isFiniteBucketNumber(usage.inputTokens) && isFiniteBucketNumber(usage.outputTokens);
}

function usageDayFor(state, dayKey) {
  let day = state.days.get(dayKey);
  if (day === undefined) {
    day = createUsageDay();
    state.days.set(dayKey, day);
  }
  return day;
}

function addToDay(day, buckets, sign) {
  day.inputTokens += sign * buckets.inputTokens;
  day.outputTokens += sign * buckets.outputTokens;
  day.cacheReadTokens += sign * buckets.cacheReadTokens;
  day.cacheWriteTokens += sign * buckets.cacheWriteTokens;
}

/**
 * Fold one event into a day-attributed usage state (token-meter semantics).
 * Mutates `state`; callers checkpoint via state.seen.
 */
function applyUsageEvent(state, event, timeZone) {
  const data = event?.data;
  if (typeof data !== 'object' || data === null) return;
  if (event.type === 'llm/retry-started') {
    if (state.last !== null && state.last.turn === data.turn && state.last.step === data.step) {
      state.last = null;
    }
    return;
  }
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return;
  const sample = usageOfEvent(event);
  if (!usageSampleIsPlausible(sample)) return;
  const { turn, step } = data;
  const buckets = bucketsFromUsage(sample);
  const previous = state.last !== null && state.last.turn === turn && state.last.step === step
    ? state.last
    : null;
  if (previous !== null && usageBucketsEqual(previous.buckets, buckets)) {
    previous.time = event.time; // same settlement re-stamped; no delta
    return;
  }
  const dayKey = usageDayKey(event.time, timeZone);
  const isMessage = event.type === 'assistant/message';
  if (previous !== null) {
    // Replacement: retract the previous sample from ITS day, add the new one
    // to the new event's day (usually the same day; splits only across
    // midnight, which is exactly the billing-fair answer).
    const previousKey = usageDayKey(previous.time, timeZone);
    const previousDay = state.days.get(previousKey);
    if (previousDay !== undefined) addToDay(previousDay, previous.buckets, -1);
    addToDay(usageDayFor(state, dayKey), buckets, +1);
  } else {
    addToDay(usageDayFor(state, dayKey), buckets, +1);
  }
  // "requests" = settled assistant messages. A slot opened by a live attempt
  // counts when its final message lands; a message replacing a message (same
  // settlement re-settled) never double-counts.
  if (isMessage && !(previous !== null && previous.fromMessage)) {
    usageDayFor(state, dayKey).requests += 1;
  }
  state.last = { turn, step, buckets, time: event.time, fromMessage: isMessage };
}

/**
 * Incrementally fold `events` into `state` (which may already hold a prefix).
 * A shorter array than the checkpoint means the log was rewritten (fork
 * replace, torn-tail repair): the state resets and refolds from zero.
 * Prunes days older than USAGE_KEEP_DAYS from `todayKey`.
 */
export function foldUsageEvents(state, events, todayKey, timeZone) {
  const list = Array.isArray(events) ? events : [];
  if (list.length < state.seen) {
    state.seen = 0;
    state.days = new Map();
    state.last = null;
  }
  for (let i = state.seen; i < list.length; i += 1) applyUsageEvent(state, list[i], timeZone);
  state.seen = list.length;
  if (todayKey !== undefined) {
    const keepFrom = shiftDayKey(todayKey, -(USAGE_KEEP_DAYS - 1));
    for (const key of state.days.keys()) {
      if (key < keepFrom) state.days.delete(key);
    }
  }
  return state;
}

/** Shift a 'YYYY-MM-DD' key by `days` (local calendar math, DST-safe). */
export function shiftDayKey(dayKey, days) {
  const [year, month, date] = String(dayKey).split('-').map((part) => Number.parseInt(part, 10));
  const shifted = new Date(year, month - 1, date + days);
  const pad = (value) => String(value).padStart(2, '0');
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}

function usageDayTotal(day) {
  return day.inputTokens + day.outputTokens + day.cacheReadTokens + day.cacheWriteTokens;
}

/**
 * Aggregate per-session states into the RPC payload.
 * @param states iterable of [sessionId, state]
 * @returns {{today, days, activeSessions}} wire shape
 */
export function buildUsagePayload(states, now = Date.now()) {
  const timeZone = systemTimeZone();
  const todayKey = usageDayKey(now, timeZone);
  const days = new Map();
  let activeSessions = 0;
  for (const [, state] of states) {
    let touchedToday = false;
    for (const [key, day] of state.days) {
      const total = usageDayTotal(day);
      if (total <= 0 && day.requests <= 0) continue;
      if (key === todayKey && (total > 0 || day.requests > 0)) touchedToday = true;
      const merged = days.get(key) ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, requests: 0 };
      merged.inputTokens += day.inputTokens;
      merged.outputTokens += day.outputTokens;
      merged.cacheReadTokens += day.cacheReadTokens;
      merged.cacheWriteTokens += day.cacheWriteTokens;
      merged.requests += day.requests;
      days.set(key, merged);
    }
    if (touchedToday) activeSessions += 1;
  }
  const series = [];
  for (let offset = -(USAGE_KEEP_DAYS - 1); offset <= 0; offset += 1) {
    const key = shiftDayKey(todayKey, offset);
    const day = days.get(key);
    series.push({
      day: key,
      isToday: offset === 0,
      inputTokens: day?.inputTokens ?? 0,
      outputTokens: day?.outputTokens ?? 0,
      cacheReadTokens: day?.cacheReadTokens ?? 0,
      cacheWriteTokens: day?.cacheWriteTokens ?? 0,
      requests: day?.requests ?? 0,
      total: day !== undefined ? usageDayTotal(day) : 0,
    });
  }
  const today = series[series.length - 1];
  return { timeZone, today, days: series, activeSessions };
}

// Host-side caches. One rescan walks every logical session through readSession
// (which validates + clones the full log); USAGE_FRESH_MS rate-limits it and
// concurrent callers share the in-flight scan. A cold scan over ~30 sessions
// costs tens of seconds, so the last completed payload is ALSO persisted to
// <stateDir>/usage-cache.json: after an app restart the first caller gets the
// previous numbers instantly (flagged stale) while a background rescan runs,
// and readSession calls are parallelized to shrink the cold-scan window.
const USAGE_FRESH_MS = 30_000;
const USAGE_STALE_WAIT_MS = 1_500;   // max time to wait for an in-flight scan when stale data exists
const USAGE_SCAN_POOL = 6;           // concurrent readSession workers
let sessionQueryService = null;
const usageSessions = new Map();
let usageResultCache = null;
let usageInflight = null;
let usageDiskSeeded = false;

function usageCacheFile() {
  return join(settingsDirectory(), 'usage-cache.json');
}

/** Read the persisted snapshot (if any) into the in-memory cache once. */
function seedUsageFromDisk() {
  if (usageDiskSeeded) return;
  usageDiskSeeded = true;
  try {
    const raw = readFileSync(usageCacheFile(), 'utf8');
    const parsed = JSON.parse(raw);
    const savedAt = typeof parsed?.savedAt === 'number' ? parsed.savedAt : 0;
    if (savedAt > 0 && isRecord(parsed?.payload)) {
      usageResultCache = { generatedAt: savedAt, payload: parsed.payload };
      debugLog('usage: seeded from disk cache');
    }
  } catch { /* no cache yet — fine */ }
}

/** Persist the last completed payload so restarts can answer instantly. */
function persistUsageToDisk() {
  try {
    const dir = settingsDirectory();
    mkdirSync(dir, { recursive: true });
    const target = usageCacheFile();
    const tmp = `${target}.tmp`;
    writeFileSync(tmp, JSON.stringify({ savedAt: usageResultCache.generatedAt, payload: usageResultCache.payload }));
    renameSync(tmp, target);
  } catch (error) {
    debugLog(`usage: cache persist failed: ${String(error?.message ?? error)}`);
  }
}

/** Wait for `promise` but no longer than `ms`; resolves null on timeout. */
function withTimeout(promise, ms) {
  return new Promise((resolvePromise) => {
    const timer = setTimeout(() => resolvePromise(null), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolvePromise(value); },
      () => { clearTimeout(timer); resolvePromise(null); },
    );
  });
}

/** Wrap the cached payload with an honest staleness flag for the client. */
function usageCacheResult() {
  if (usageResultCache === null) return null;
  const stale = Date.now() - usageResultCache.generatedAt > USAGE_FRESH_MS;
  return { ok: true, value: { ...usageResultCache.payload, stale } };
}

async function scanUsage(log) {
  const service = sessionQueryService;
  if (service === null || typeof service.listSessions !== 'function' || typeof service.readSession !== 'function') {
    return failure('unavailable', 'sessionQuery service is not available on this Host.');
  }
  const timeZone = systemTimeZone();
  const todayKey = usageDayKey(Date.now(), timeZone);
  const records = await service.listSessions();
  const live = new Set();
  const ids = [];
  for (const record of Array.isArray(records) ? records : []) {
    const id = record?.header?.id;
    if (id === undefined) continue;
    live.add(id);
    ids.push(id);
  }
  // Parallel workers: per-session fold states are independent, and readSession
  // (validate + clone of the full log) dominates the cold-scan cost.
  let cursor = 0;
  const worker = async () => {
    while (cursor < ids.length) {
      const id = ids[cursor++];
      try {
        const snapshot = await service.readSession(id);
        const events = Array.isArray(snapshot?.events) ? snapshot.events : [];
        const state = usageSessions.get(id) ?? createUsageState();
        foldUsageEvents(state, events, todayKey, timeZone);
        usageSessions.set(id, state);
      } catch (error) {
        debugLog(`usage: session ${String(id)} skipped: ${String(error?.message ?? error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(USAGE_SCAN_POOL, ids.length)) }, worker));
  for (const id of usageSessions.keys()) {
    if (!live.has(id)) usageSessions.delete(id);
  }
  const payload = buildUsagePayload(usageSessions);
  usageResultCache = { generatedAt: Date.now(), payload };
  persistUsageToDisk();
  return { ok: true, value: { ...payload, stale: false } };
}

async function handleUsageToday(payload) {
  const force = isRecord(payload) && payload.force === true;
  seedUsageFromDisk();
  const now = Date.now();
  if (!force && usageResultCache !== null && now - usageResultCache.generatedAt < USAGE_FRESH_MS) {
    return usageCacheResult();
  }
  const hadCache = usageResultCache !== null;
  if (usageInflight === null) {
    usageInflight = scanUsage(console);
    const settle = () => { usageInflight = null; };
    usageInflight.then(settle, settle);
  }
  if (hadCache) {
    // Stale-but-present data: never block the caller for a cold rescan —
    // wait briefly, then hand back the previous numbers flagged stale.
    const scan = withTimeout(usageInflight, USAGE_STALE_WAIT_MS);
    const settled = await scan;
    if (settled !== null && usageResultCache !== null) return usageCacheResult();
    return usageCacheResult();
  }
  return usageInflight;
}

function resetUsageState() {
  usageSessions.clear();
  usageResultCache = null;
  usageInflight = null;
  usageDiskSeeded = false; // allow re-seeding from disk after the service returns
}

async function dispatch(method, payload) {
  const handler = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined;
  if (handler === undefined) {
    return failure('bad-request', `Unknown method: ${String(method)}`);
  }
  try {
    const result = (await handler(payload)) ?? { ok: true, value: null };
    debugLog(`method=${method} → ${result?.ok === true ? 'ok' : `error:${result?.error?.code}`}`);
    return result;
  } catch (error) {
    debugLog(`method=${method} → threw ${String(error?.message ?? error)}`);
    return failure('internal', String(error?.message ?? error), { method });
  }
}

// ---- leg 1: bare webServer `exact` route (Node-style request/response) ----

function nodeReply(response, status, body, contentType = 'application/json') {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  response.writeHead(status, {
    'content-type': `${contentType}; charset=utf-8`,
    'content-length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

async function handleNodeRequest(request, response, log) {
  try {
    const headers = request.headers ?? {};
    if (!isLoopbackAuthority(headers.host) || !isLoopbackOrigin(headers.origin)) {
      return nodeReply(response, 403, 'forbidden', 'text/plain');
    }
    if (!passesFetchSite(headers['sec-fetch-site'])) {
      return nodeReply(response, 403, 'forbidden', 'text/plain');
    }
    if (request.method !== 'POST') return nodeReply(response, 405, 'method not allowed', 'text/plain');
    const contentType = String(headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      return nodeReply(response, 415, 'content type must be application/json', 'text/plain');
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    let message;
    try {
      message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return nodeReply(response, 400, 'body is not JSON', 'text/plain');
    }
    const rpcId = typeof message?.rpcId === 'string' ? message.rpcId : 'invalid-request';
    const call = message?.payload;
    if (!isRecord(message) || message.type !== 'client-request'
      || message.method !== RPC_KEY || !isRecord(call) || typeof call.method !== 'string'
      || !Object.hasOwn(call, 'payload')) {
      return nodeReply(response, 200, {
        type: 'server-response', rpcId,
        result: failure('bad-request', 'Invalid dsh-tools request.'),
      });
    }
    log(`[dsh-tools] ${call.method} invoked`);
    const result = await dispatch(call.method, call.payload);
    log(`[dsh-tools] ${call.method} → ${result?.ok ? 'ok' : `error:${result?.error?.code}`}`);
    return nodeReply(response, 200, { type: 'server-response', rpcId, result });
  } catch (error) {
    try { nodeReply(response, 500, 'dsh-tools handler failed', 'text/plain'); } catch { /* gone */ }
    const logTarget = console;
    (logTarget.warn ?? logTarget.log).call(logTarget, `[dsh-tools] route error: ${error?.message ?? error}`);
  }
}

function installWebServerRoute(ctx, log) {
  const webServer = typeof ctx?.webServer?.register === 'function' ? ctx.webServer : null;
  if (webServer === null) {
    log('[dsh-tools] webServer service unavailable; exact route skipped', 'warn');
    return () => {};
  }
  let unregister = null;
  try {
    log('[dsh-tools] route mounted on webServer (exact)');
    debugLog('webServer route mounted');
    unregister = webServer.register({
      kind: 'exact',
      path: `/api/${RPC_KEY}`,
      handler: (request, response) => { void handleNodeRequest(request, response, log); },
    });
  } catch (error) {
    log(`[dsh-tools] webServer route mount failed: ${error?.message ?? error}`, 'warn');
    debugLog(`webServer route mount FAILED: ${String(error?.message ?? error)}`);
  }
  return () => {
    try { unregister?.(); } catch { /* already gone */ }
  };
}

// ---- leg 2: connection.fetch bus (hot-reload fallback) ----

function installConnectionFetch(ctx, log) {
  const connection = typeof ctx?.connection?.fetch?.register === 'function' ? ctx.connection : null;
  if (connection === null) {
    log('[dsh-tools] connection.fetch unavailable; fallback leg skipped', 'warn');
    return () => {};
  }
  let unregister = null;
  try {
    unregister = connection.fetch.register({
    path: `/api/${RPC_KEY}`,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const headers = request.headers;
      if (!isLoopbackAuthority(headers.get('host')) || !isLoopbackOrigin(headers.get('origin'))) {
        return new Response('forbidden', { status: 403 });
      }
      if (!passesFetchSite(headers.get('sec-fetch-site'))) {
        return new Response('forbidden', { status: 403 });
      }
      if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
      if (headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        return new Response('content type must be application/json', { status: 415 });
      }
      let message;
      try {
        message = await request.json();
      } catch {
        return new Response('body is not JSON', { status: 400 });
      }
      const rpcId = typeof message?.rpcId === 'string' ? message.rpcId : 'invalid-request';
      const call = message?.payload;
      if (!isRecord(message) || message.type !== 'client-request'
        || message.method !== RPC_KEY || !isRecord(call) || typeof call.method !== 'string'
        || !Object.hasOwn(call, 'payload')) {
        return Response.json({
          type: 'server-response', rpcId,
          result: failure('bad-request', 'Invalid dsh-tools request.'),
        });
      }
      log(`[dsh-tools] ${call.method} invoked (fetch leg)`);
      const result = await dispatch(call.method, call.payload);
      return Response.json({ type: 'server-response', rpcId, result: result ?? { ok: true, value: null } });
    },
  });
  } catch (error) {
    log(`[dsh-tools] connection.fetch mount failed: ${error?.message ?? error}`, 'warn');
    debugLog(`connection.fetch mount FAILED: ${String(error?.message ?? error)}`);
  }
  return () => { try { unregister?.(); } catch { /* already gone */ } };
}

export function apply(ctx) {
  const log = (message, level = 'info') => {
    const target = ctx?.logger ?? console;
    try {
      (target[level] ?? target.log).call(target, message);
    } catch {
      console.log(message);
    }
  };
  log(`[dsh-tools] host module loaded (${MODULE_VERSION})`);
  debugLog(`host module loaded (${MODULE_VERSION})`);
  const stopRoute = installWebServerRoute(ctx, log);
  const stopFetch = installConnectionFetch(ctx, log);
  // Runtime child fibers: capture optional services when this Host provides
  // them. Pending forever is fine — suggest degrades to a clear error.
  const stopLlm = captureService(ctx, 'llm', (service) => { llmService = service; }, () => { llmService = null; }, log);
  const stopSelector = captureService(ctx, 'agentDefaultModel', (service) => { modelSelector = service; }, () => { modelSelector = null; }, log);
  // v0.13.0: mode switching reads the live Agent registry (lookup + turn
  // boundary) and the agent-preset registry (roster + recompose).
  const stopAgents = captureService(ctx, 'agents', (service) => { agentsService = service; }, () => { agentsService = null; }, log);
  const stopAgentPresets = captureService(ctx, 'agentPresets', (service) => { agentPresetsService = service; }, () => { agentPresetsService = null; }, log);
  const stopRegistry = captureService(ctx, 'workspaceRegistry', (service) => { workspaceRegistryService = service; }, () => { workspaceRegistryService = null; }, log);
  const stopHmr = captureService(ctx, 'hmr', (service) => { hmrService = service; }, () => { hmrService = null; }, log);
  const stopSessionQuery = captureService(ctx, 'sessionQuery', (service) => {
    sessionQueryService = service;
    resetUsageState(); // new Host generation: no stale cross-day aggregates
  }, () => { sessionQueryService = null; }, log);
  // v0.10.0: shared terminals ride the harness subprocess service (PTY
  // primitive); the shared_terminal_* tools live on their own tools fiber.
  const stopSubprocess = captureService(ctx, 'subprocess', (service) => { subprocessService = service; }, () => { subprocessService = null; }, log);
  const stopClientModules = captureService(ctx, 'clientModules', (service) => { clientModulesService = service; globalThis[CLIENT_MODULES_KEY] = service; }, () => { clientModulesService = null; }, log);
  const stopTools = captureToolServices(ctx, log);
  const stopSkills = captureSkills(ctx, log);
  // v0.9.0: the auto suggested reply drafts from the LOGGED assistant text, so
  // subscribe to the Session event feed (turn/end). Events need no `inject`.
  let stopSessionEvents = () => {};
  try {
    if (typeof ctx?.on === 'function') {
      const dispose = ctx.on('session/event', onSessionEvent);
      stopSessionEvents = () => { try { dispose?.(); } catch { /* already gone */ } };
      log('[dsh-tools] session/event feed subscribed (auto suggested reply)');
      debugLog('session/event feed subscribed');
    }
  } catch (error) {
    log(`[dsh-tools] session/event subscription failed: ${error?.message ?? error}`, 'warn');
  }
  // Teardown: Cordis only honors ctx.effect() disposers on plugin stop — a
  // plain return value is IGNORED, which left routes owned by dead fibers
  // serving stale code after HMR swaps (found 2026-11-23: /api/dsh-tools was
  // still answered by the v0.6.0 fiber across three "hot" updates). Register
  // the real hook when present; keep the return value for bare test stubs.
  let tornDown = false;
  const stops = [stopSessionEvents, stopSessionQuery, stopHmr, stopRegistry, stopSelector, stopLlm, stopAgents, stopAgentPresets, stopTools, stopSkills, stopSubprocess, stopClientModules, stopFetch, stopRoute];
  const teardown = () => {
    if (tornDown) return;
    tornDown = true;
    resetUsageState();
    resetAutoSuggestState();
    // v0.8.1: interactive console sessions must not outlive the plugin —
    // kill every still-running child (pull / prisma) so hot-swaps and
    // uninstalls never leak processes.
    for (const session of scProcSessions.values()) {
      try { killScProcTree(session, 'teardown'); } catch { /* already gone */ }
    }
    // Shared terminals are deliberately NOT killed here: they belong to the
    // Host, not to this plugin generation, and the next generation adopts
    // them through the globalThis registry. They die with the Host.
    for (const stop of stops) {
      try { stop(); } catch { /* already gone */ }
    }
  };
  if (typeof ctx?.effect === 'function') {
    try {
      ctx.effect(() => teardown);
    } catch (error) {
      log(`[dsh-tools] ctx.effect registration failed: ${error?.message ?? error}`, 'warn');
    }
  }
  return teardown;
}

/** Attach a runtime child fiber for one optional service; returns a stop(). */
function captureService(ctx, serviceName, onReady, onLost, log) {
  try {
    if (typeof ctx?.inject !== 'function') return () => {};
    // Named function (fn.name = serviceName) so the child fiber gets a unique
    // plugin name inside the group.
    const applyService = { [serviceName]: (serviceCtx) => {
      const service = serviceCtx?.[serviceName];
      if (service !== undefined && service !== null) {
        onReady(service);
        log(`[dsh-tools] ${serviceName} service captured`);
        debugLog(`${serviceName} service captured`);
      }
      return () => onLost();
    } }[serviceName];
    const fiber = ctx.inject([serviceName], applyService);
    return () => {
      try { fiber?.dispose?.(); } catch { /* already gone */ }
      onLost();
    };
  } catch (error) {
    log(`[dsh-tools] ${serviceName} capture failed: ${error?.message ?? error}`, 'warn');
    return () => {};
  }
}
