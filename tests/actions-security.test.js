import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSlotAction, shouldCollapseAfter } from '../src/core/slots/slotActions.js';
import { defaultSlot } from '../src/core/storage/configSchema.js';
import { sanitizeWindowsPath, checkUrl, parseArgs, expandEnvVars, samePath } from '../src/core/security/pathPolicy.js';
import { buildCommandRunner } from '../src/core/security/commandPolicy.js';
import { matchWindows, chooseWindow } from '../src/core/applications/windowMatcher.js';

const files = new Set(['c:\\program files\\app\\app.exe', 'c:\\users\\u\\doc.pdf', 'c:\\tools\\run.bat', 'c:\\tools\\tool.exe', 'c:\\tools\\script.ps1', 'c:\\users\\u\\desktop\\app.lnk']);
const dirs = new Set(['c:\\users\\u', 'c:\\program files\\app', 'c:\\tools', 'c:\\work']);
const fsx = {
  exists: (p) => files.has(p.toLowerCase()) || dirs.has(p.toLowerCase()),
  isFile: (p) => files.has(p.toLowerCase()),
  isDir: (p) => dirs.has(p.toLowerCase()),
};
const env = { USERPROFILE: 'C:\\Users\\u', ProgramFiles: 'C:\\Program Files' };
const ctx = (security = {}) => ({ fs: fsx, env, systemRoot: 'C:\\Windows', security: { allowCommands: false, commandAllowlist: [], extraUrlSchemes: [], ...security } });
const slot = (patch) => ({ ...defaultSlot(0), ...patch, behavior: { ...defaultSlot(0).behavior, ...(patch.behavior || {}) } });

test('Windows paths: normalization, environment variables, quotes, invalid paths', () => {
  assert.deepEqual(sanitizeWindowsPath('"%ProgramFiles%\\App\\app.exe"', env), { ok: true, path: 'C:\\Program Files\\App\\app.exe' });
  assert.equal(sanitizeWindowsPath('C:/Users/u/../u/doc.pdf', env).path, 'C:\\Users\\u\\doc.pdf');
  assert.equal(sanitizeWindowsPath('\\\\server\\share\\a.txt', env).ok, true);
  assert.equal(sanitizeWindowsPath('app.exe', env).ok, false);
  assert.equal(sanitizeWindowsPath('C:\\a|b.exe', env).ok, false);
  assert.equal(sanitizeWindowsPath('C:\\a\0.exe', env).ok, false);
  assert.equal(sanitizeWindowsPath('%NOPE%\\a.exe', env).ok, false);
  assert.equal(sanitizeWindowsPath('', env).ok, false);
  assert.equal(expandEnvVars('%userprofile%\\x', env), 'C:\\Users\\u\\x');
  assert.ok(samePath('C:\\TOOLS\\Tool.exe', 'c:/tools/tool.exe'));
});

test('URL: allowed and forbidden schemes', () => {
  assert.equal(checkUrl('example.com').url, 'https://example.com/');
  assert.equal(checkUrl('mailto:a@b.c').ok, true);
  assert.equal(checkUrl('ms-settings:display').ok, true);
  for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/system32/calc.exe', 'data:text/html,x', 'vbscript:x']) assert.equal(checkUrl(bad).ok, false, bad);
  assert.equal(checkUrl('steam://run/1').ok, false);
  assert.equal(checkUrl('steam://run/1', ['steam']).ok, true);
  assert.equal(checkUrl('').ok, false);
});

test('argument parsing per Windows command-line rules', () => {
  assert.deepEqual(parseArgs('-a "two words" three'), ['-a', 'two words', 'three']);
  assert.deepEqual(parseArgs('--path="C:\\Program Files\\x" --flag'), ['--path=C:\\Program Files\\x', '--flag']);
  assert.deepEqual(parseArgs('say \\"hi\\"'), ['say', '"hi"']);
  assert.deepEqual(parseArgs('C:\\dir\\ next'), ['C:\\dir\\', 'next']);
  assert.deepEqual(parseArgs('""'), ['']);
  assert.deepEqual(parseArgs('   '), []);
});

test('commands: disabled by default, allowlist only, no metacharacters', () => {
  const cmd = { executable: 'C:\\tools\\tool.exe', args: '--x 1' };
  assert.match(buildCommandRunner(cmd, { allowCommands: false, allowlist: ['C:\\tools\\tool.exe'] }).error, /disabled/);
  assert.match(buildCommandRunner(cmd, { allowCommands: true, allowlist: [] }).error, /not in the allowlist/);
  assert.deepEqual(buildCommandRunner(cmd, { allowCommands: true, allowlist: ['c:/TOOLS/tool.exe'] }), { ok: true, file: 'C:\\tools\\tool.exe', args: ['--x', '1'] });
  const bat = buildCommandRunner({ executable: 'C:\\tools\\run.bat', args: 'a b' }, { allowCommands: true, allowlist: ['C:\\tools\\run.bat'] });
  assert.equal(bat.file, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepEqual(bat.args.slice(0, 3), ['/d', '/s', '/c']);
  assert.match(buildCommandRunner({ executable: 'C:\\tools\\run.bat', args: 'a & calc' }, { allowCommands: true, allowlist: ['C:\\tools\\run.bat'] }).error, /metacharacters/);
  assert.match(buildCommandRunner({ executable: 'C:\\tools\\run.bat', args: '%PATH%' }, { allowCommands: true, allowlist: ['C:\\tools\\run.bat'] }).error, /metacharacters/);
  const ps = buildCommandRunner({ executable: 'C:\\tools\\script.ps1', args: '-Name "x y"' }, { allowCommands: true, allowlist: ['C:\\tools\\script.ps1'] });
  assert.ok(ps.file.endsWith('powershell.exe'));
  assert.deepEqual(ps.args, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\tools\\script.ps1', '-Name', 'x y']);
  assert.match(buildCommandRunner({ executable: 'C:\\tools\\doc.pdf' }, { allowCommands: true, allowlist: ['C:\\tools\\doc.pdf'] }).error, /cannot be executed/);
});

test('action plan: app with smart switching', () => {
  const p = planSlotAction(slot({ actionType: 'app', target: '%ProgramFiles%\\App\\app.exe', args: '--new-tab "a b"', behavior: { multiWindow: 'cycle' } }), ctx());
  assert.equal(p.type, 'app');
  assert.equal(p.smart, true);
  assert.deepEqual(p.criteria, { exePath: 'C:\\Program Files\\App\\app.exe', exeName: 'app.exe', titlePattern: '' });
  assert.deepEqual(p.launch, { kind: 'spawn', file: 'C:\\Program Files\\App\\app.exe', args: ['--new-tab', 'a b'], cwd: 'C:\\Program Files\\App' });
  const always = planSlotAction(slot({ actionType: 'app', target: 'C:\\Program Files\\App\\app.exe', behavior: { multiWindow: 'new' } }), ctx());
  assert.equal(always.smart, false);
  const byName = planSlotAction(slot({ actionType: 'app', target: 'C:\\Program Files\\App\\app.exe', behavior: { matchBy: 'name' } }), ctx());
  assert.equal(byName.criteria.exePath, '');
  const lnk = planSlotAction(slot({ actionType: 'app', target: 'C:\\Users\\u\\Desktop\\app.lnk' }), ctx());
  assert.equal(lnk.launch.kind, 'shellOpen');
  assert.equal(lnk.needsShortcutResolve, true);
});

test('action plan: errors instead of crashes', () => {
  assert.match(planSlotAction(slot({ actionType: 'app', target: 'C:\\missing\\x.exe' }), ctx()).error, /not found/);
  assert.match(planSlotAction(slot({ actionType: 'app', target: 'C:\\Users\\u\\doc.pdf' }), ctx()).error, /is not an app or shortcut/);
  assert.match(planSlotAction(slot({ actionType: 'app', target: 'C:\\Program Files\\App\\app.exe', workingDir: 'C:\\nope' }), ctx()).error, /Working folder/);
  assert.match(planSlotAction(slot({ actionType: 'file', target: 'C:\\Users\\u\\nope.pdf' }), ctx()).error, /not found/);
  assert.match(planSlotAction(slot({ actionType: 'folder', target: 'C:\\Users\\u\\doc.pdf' }), ctx()).error, /not found/);
  assert.match(planSlotAction(slot({ actionType: 'none' }), ctx()).error, /No action assigned/);
  assert.match(planSlotAction(slot({ actionType: 'url', url: 'javascript:alert(1)' }), ctx()).error, /is blocked/);
  assert.match(planSlotAction(slot({ enabled: false, actionType: 'url', url: 'https://a.b' }), ctx()).error, /disabled/);
});

test('action plan: file, folder, URL, command, internal action', () => {
  assert.deepEqual(planSlotAction(slot({ actionType: 'file', target: 'C:\\Users\\u\\doc.pdf' }), ctx()), { type: 'openPath', path: 'C:\\Users\\u\\doc.pdf' });
  assert.deepEqual(planSlotAction(slot({ actionType: 'folder', target: '%USERPROFILE%' }), ctx()), { type: 'openPath', path: 'C:\\Users\\u' });
  assert.deepEqual(planSlotAction(slot({ actionType: 'url', url: 'https://example.com/a?b=1' }), ctx()), { type: 'openExternal', url: 'https://example.com/a?b=1' });
  const c = planSlotAction(slot({ actionType: 'command', target: 'C:\\tools\\tool.exe', args: '-v', workingDir: 'C:\\work' }), ctx({ allowCommands: true, commandAllowlist: ['C:\\tools\\tool.exe'] }));
  assert.deepEqual(c, { type: 'command', file: 'C:\\tools\\tool.exe', args: ['-v'], cwd: 'C:\\work', windowsVerbatimArguments: false });
  assert.equal(planSlotAction(slot({ actionType: 'command', target: 'C:\\tools\\tool.exe' }), ctx()).type, 'error');
  assert.deepEqual(planSlotAction(slot({ actionType: 'internal', internalCommand: 'openEditor' }), ctx()), { type: 'internal', command: 'openEditor' });
});

test('action plan: switch to window by exe name, path or title', () => {
  const byName = planSlotAction(slot({ actionType: 'switch', target: 'Chrome.exe' }), ctx());
  assert.deepEqual(byName.criteria, { exePath: '', exeName: 'chrome.exe', titlePattern: '' });
  assert.equal(byName.launch, null);
  const byPath = planSlotAction(slot({ actionType: 'switch', target: 'C:\\Program Files\\App\\app.exe', behavior: { launchIfNotFound: true } }), ctx());
  assert.equal(byPath.launch.file, 'C:\\Program Files\\App\\app.exe');
  const byTitle = planSlotAction(slot({ actionType: 'switch', target: '', behavior: { titlePattern: 'Mail' } }), ctx());
  assert.equal(byTitle.criteria.titlePattern, 'Mail');
  assert.match(planSlotAction(slot({ actionType: 'switch', target: '' }), ctx()).error, /Specify/);
});

test('minimize after action: per-slot setting overrides the global one', () => {
  assert.equal(shouldCollapseAfter(slot({ behavior: { collapseAfter: 'inherit' } }), { collapseAfterAction: true }), true);
  assert.equal(shouldCollapseAfter(slot({ behavior: { collapseAfter: 'no' } }), { collapseAfterAction: true }), false);
  assert.equal(shouldCollapseAfter(slot({ behavior: { collapseAfter: 'yes' } }), { collapseAfterAction: false }), true);
});

const W = [
  { hwnd: 300, pid: 1, exePath: 'C:\\Program Files\\App\\app.exe', title: 'Document 1 — App', minimized: false },
  { hwnd: 100, pid: 2, exePath: 'C:\\Other\\other.exe', title: 'Other', minimized: false },
  { hwnd: 200, pid: 1, exePath: 'C:\\PROGRAM FILES\\APP\\APP.EXE', title: 'Mail — App', minimized: true },
  { hwnd: 400, pid: 3, exePath: 'C:\\Program Files\\App\\app.exe', title: 'Document 2 — App', minimized: false },
];
const crit = { exePath: 'C:\\Program Files\\App\\app.exe', exeName: 'app.exe', titlePattern: '' };

test('finding app windows: by path (case-insensitive), by name, by title', () => {
  assert.deepEqual(matchWindows(W, crit).map((w) => w.hwnd), [300, 200, 400]);
  assert.deepEqual(matchWindows(W, { exePath: '', exeName: 'other.exe' }).map((w) => w.hwnd), [100]);
  assert.deepEqual(matchWindows(W, { exePath: '', exeName: '', titlePattern: 'x' }).length, 4);
  assert.deepEqual(matchWindows(W, { exePath: '', exeName: '' }), []);
});

test('window selection: last active, cycle, by title, new instance, minimize', () => {
  assert.equal(chooseWindow(W, crit, { mode: 'recent', foregroundHwnd: 100 }).window.hwnd, 300);
  // cycle: window 300 is active → next in stable hwnd order (200, 300, 400) — 400
  assert.equal(chooseWindow(W, crit, { mode: 'cycle', foregroundHwnd: 300 }).window.hwnd, 400);
  assert.equal(chooseWindow(W, crit, { mode: 'cycle', foregroundHwnd: 400 }).window.hwnd, 200);
  assert.equal(chooseWindow(W, crit, { mode: 'cycle', foregroundHwnd: 100 }).window.hwnd, 300, 'app is not active — top window');
  assert.equal(chooseWindow(W, { ...crit, titlePattern: 'mail' }, { mode: 'title' }).window.hwnd, 200);
  assert.equal(chooseWindow(W, { ...crit, titlePattern: 'no such' }, { mode: 'title' }).action, 'launch');
  assert.equal(chooseWindow(W, crit, { mode: 'new' }).action, 'launch');
  assert.equal(chooseWindow([], crit, { mode: 'cycle' }).action, 'launch');
  const single = [W[1]];
  assert.equal(chooseWindow(single, { exePath: '', exeName: 'other.exe' }, { mode: 'cycle', foregroundHwnd: 100, minimizeIfActive: true }).action, 'minimize');
  assert.equal(chooseWindow(single, { exePath: '', exeName: 'other.exe' }, { mode: 'cycle', foregroundHwnd: 0, minimizeIfActive: true }).action, 'activate');
});
