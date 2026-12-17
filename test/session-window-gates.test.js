// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session in a window of its own (views/session-window/session-window.ts since R19) runs the main
// window's page. In it, app.js and the other files shared with upstream skip
// what only the main window does: restoring the terminals, the active session
// and the task log at start, saving the session marks, the project windows'
// runs, the status bar and the What's new announcement. A session window opens
// its own session and nothing else, since opening one takes its output.
//
// The files shared with upstream carry one-line hooks: SESSION_WINDOW beside
// PROJECT_WINDOW, the boot branch, and the hooks that keep a terminal quiet
// while a reattach replays its buffer (session-window.js) or while it stands
// for a session shown in another window (session-window-host.js). These are
// source checks of those hooks; test/session-window.test.js runs the logic.
const srcPaths = require('../testing/paths');
const { rendererScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const read = name => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');
// R22a: app.js is the ten modules of src/renderer/app/shell now (in app.js's order); the assertions about its text read them.
const SHELL = ['core', 'activity', 'ipc', 'sidebar-controls', 'running', 'projects', 'open-session', 'tabs', 'init', 'status-bar'];
const shellText = SHELL.map(name => fs.readFileSync(srcPaths.file(`src/renderer/app/shell/${name}.ts`), 'utf8')).join('\n');

/** The source of a top-level function: from its header to its closing brace. */
function body(source, header) {
  const start = source.indexOf(header);
  assert.ok(start !== -1, `${header} not found`);
  return source.slice(start, source.indexOf('\n}\n', start) + 3);
}

test('the session window is gated like a project window', () => {
  // R24: the page's module entry as the classic tag of its bundle, its vendor tags where they were (testing/classic/pages.js).
  const html = require('../testing/classic/pages').withVendorTags(read('index.html'), 'index');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(match => match[1]);
  const at = name => scripts.indexOf(name);
  // Read before the other scripts, as PROJECT_WINDOW is. Neither has a tag any more: project-window.js is TypeScript
  // (R20b, views/project-page/project-window.ts) and session-window.js too (R19); the islands bundle, which loads
  // before every classic script, installs the project page (and its project window) before the session window.
  assert.ok(at('project-window.js') === -1 && at('islands-index.js') !== -1, scripts.join(' '));
  assert.ok(at('session-window.js') === -1 && at('session-window-host.js') === -1, scripts.join(' '));
  const islands = fs.readFileSync(srcPaths.file('src/renderer/islands/index.tsx'), 'utf8');
  assert.ok(fs.readFileSync(srcPaths.file('src/renderer/views/project-page/shell-install.ts'), 'utf8').includes('installProjectWindow();'));
  const sessionWindowAt = islands.indexOf('installSessionWindow();');
  assert.ok(sessionWindowAt !== -1, 'installSessionWindow() is called');
  assert.ok(islands.indexOf('installProjectPage();') !== -1 && islands.indexOf('installProjectPage();') < sessionWindowAt, 'project page before the session window');
  // The main window's side comes after the overview, whose cards and docked panes it fills (the overview is TypeScript
  // now, R18a: installed by the islands bundle, which loads before every classic script).
  assert.ok(islands.indexOf('installSessionWindowHost();') > sessionWindowAt, 'installSessionWindowHost() follows installSessionWindow()');
  assert.ok(sessionWindowAt > islands.indexOf('installSessionOverview();'), 'after the overview');
  assert.ok(at('session-overview.js') === -1, scripts.join(' '));

  const app = shellText;
  // Beside every PROJECT_WINDOW of app.js (the shell's code lines; the active session's first value is state.ts's now): the active session to restore, the
  // session marks and their publishing, the project windows' runs and the
  // status bar. Two lines are the project window's alone: its boot branch, and
  // setActiveSession's return (a session window still switches its file panel
  // and buttons there, and only leaves the saved active session alone).
  // (R23c: the window's mode is read through state.ts's projectWindow() and sessionWindow().)
  const lines = app.split('\n').filter(line => line.includes('projectWindow()') && !/^\s*(\/\/|declare |import )/.test(line));
  const own = [
    "  if (projectWindow()) { step('project window', showProjectWindow); return; }",
    '  if (projectWindow()) return;',
  ];
  const shared = lines.filter(line => !own.includes(line));
  assert.equal(lines.length - shared.length, 2, lines.join('\n'));
  assert.equal(shared.length, 5, shared.join('\n'));
  for (const line of shared) assert.ok(line.includes('sessionWindow()'), line);
  assert.ok(fs.readFileSync(srcPaths.file('src/renderer/app/shell/state.ts'), 'utf8').includes("function initialActiveSession(): string | null {\n  if (projectWindow() || sessionWindow()) return null;\n"));
  assert.ok(body(app, 'export function saveSessionNotices()').includes('  if (projectWindow() || sessionWindow()) return;\n'));
  assert.ok(app.includes('if (!projectWindow() && !sessionWindow()) window.api.publishSessionNotices(sessionNotices());'));
  assert.ok(app.includes('if (!projectWindow() && !sessionWindow()) {\n    window.api.onProjectWindowRun('));
  assert.ok(app.includes("const showStatus = !!el('statusBarResources') && !projectWindow() && !sessionWindow();"));
  // The resources' click and keys: StatusBar's onOpenResources, given in the main window only (R22a, status-bar.ts).
  assert.ok(app.includes('const mainWindow = !projectWindow() && !sessionWindow();'));
  assert.ok(app.includes('onOpenResources: mainWindow ? () => openProcessViewer() : undefined,'));

  // At start, before anything is reopened: no task log, no terminal, no active session.
  // (The restore is restoreWorkspace in init.ts: its steps in order, each on its own.)
  const start = app.indexOf('async function restoreWorkspace(): Promise<void> {');
  const boot = app.slice(start, app.indexOf('\n}\n', start));
  const branch = boot.indexOf("  if (sessionWindow()) { await stepAsync('session window', startSessionWindow); return; }\n");
  assert.ok(start !== -1 && branch > boot.indexOf("if (projectWindow()) { step('project window', showProjectWindow); return; }"), boot);
  assert.ok(branch < boot.indexOf('rememberedTab()'), boot);
  assert.ok(branch < boot.indexOf("await stepAsync('task view', restoreActiveTaskView);"), boot);
  assert.ok(branch < boot.indexOf("await stepAsync('raw terminals', restorePersistedTerminalProcesses);"), boot);
  assert.ok(branch < boot.indexOf("step('active session', restoreActiveSession);"), boot);

  // No Session Overview, nor the usage time the main window counts.
  assert.ok(body(read('session-overview.js'), 'function sessionOverviewUnavailable()').includes('!!projectWindow() || !!sessionWindow()'));
  assert.ok(require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/renderer/views/star/StarBox.tsx'), 'utf8').includes('if (projectWindow() || sessionWindow()) return undefined;'));

  // The terminal area alone, at the window's full size.
  const style = read('style.css');
  const block = style.slice(style.indexOf('body.session-window #sidebar,'));
  assert.ok(block.startsWith([
    'body.session-window #sidebar,',
    'body.session-window #sidebar-resize-handle,',
    'body.session-window #project-viewer,',
    'body.session-window #status-bar,',
    'body.session-window #update-toast { display: none !important; }',
    'body.session-window #main.project-working #terminal-area { top: 0; }',
  ].join('\n')), block.slice(0, 400));
});

test('a session window keeps its active session to itself, and its panel and buttons follow it', () => {
  const calls = [];
  const storage = name => ({
    setItem: (key, value) => calls.push([name, 'set', key, value]),
    removeItem: key => calls.push([name, 'remove', key]),
  });
  const run = windowKind => {
    calls.length = 0;
    const context = vm.createContext({
      PROJECT_WINDOW: windowKind === 'project' ? { projectId: 'p' } : null,
      SESSION_WINDOW: windowKind === 'session' ? { sessionId: 'S1' } : null,
      ACTIVE_SESSION_KEY: 'activeSessionId',
      activeSessionId: null,
      sessionStorage: storage('session'),
      localStorage: storage('local'),
      switchPanel: id => calls.push(['panel', id]),
      updateCommandCatalogButton: () => calls.push(['commands']),
      updatePromptImproverButton: () => calls.push(['improve']),
    });
    // setActiveSession is app/shell/core.ts now, run as a classic script (it reads the page's globals by bare name).
    vm.runInContext(rendererScript({ modules: ['app/shell/core'], names: ['setActiveSession'] }), context);
    context.setActiveSession('S1');
    context.setActiveSession(null);
    return calls.slice();
  };
  const follows = [['panel', 'S1'], ['commands'], ['improve'], ['panel', null], ['commands'], ['improve']];
  assert.deepEqual(run('session'), follows);
  assert.deepEqual(run('project'), []);
  assert.deepEqual(run('main'), [
    ['session', 'set', 'activeSessionId', 'S1'], ['local', 'set', 'activeSessionId', 'S1'], ...follows.slice(0, 3),
    ['session', 'remove', 'activeSessionId'], ['local', 'remove', 'activeSessionId'], ...follows.slice(3),
  ]);
});

test('a reattach and a shadow terminal stay quiet through one-line hooks', () => {
  // A terminal made for a live session holds its replies from the start…
  const entry = body(read('terminal-manager.js'), 'function createTerminalEntry(');
  // (R23c: beginTerminalReplay is imported from views/session-window/session-window.ts, called plainly.)
  const begin = entry.indexOf('  beginTerminalReplay(entry);\n');
  assert.ok(begin !== -1, entry);
  assert.ok(begin < entry.indexOf('  openSessions.set(sessionId, entry);'), entry);
  // …and a shadow (a session shown in another window) does not size the PTY.
  assert.ok(entry.includes([
    '  terminal.onResize(({ cols, rows }) => {',
    '    if (entry.shadow) return;',
    '    window.api.resizeTerminal(entry.session.sessionId, cols, rows);',
  ].join('\n')), entry);

  // Each reattach lets the terminal answer again once xterm has read the replay.
  // (R23c: endTerminalReplay is imported; openSessionNow is the base of openSession's chain.)
  const hook = 'endTerminalReplay(entry, result);';
  const open = body(shellText, 'async function openSessionNow(');
  // (The call is made inside answerOfStart, which answers a start that throws as one that failed: the hook still follows it at once.)
  assert.ok(open.includes(`    return (await window.api.openTerminal(sessionId, projectPath, false, resumeOptions)) as OpenTerminalResult;\n  });\n  ${hook}\n`), open);
  // openRawTerminalSession is TypeScript now (views/dialogs/session-launch.ts, a chain the windows wrap over
  // startRawTerminal): the same hook, imported from the session window's module (R23e).
  const launchSource = fs.readFileSync(srcPaths.file('src/renderer/views/dialogs/session-launch.ts'), 'utf8');
  const raw = body(launchSource, 'async function startRawTerminal(');
  const call = raw.indexOf('  const result = await answerOfStart(async () => (await window.api.openTerminal(');
  const after = raw.indexOf('  })) as OpenTerminalResult);\n', call) + '  })) as OpenTerminalResult);\n'.length;
  assert.ok(call !== -1 && raw.slice(after).startsWith('  endTerminalReplay(entry as Parameters<typeof endTerminalReplay>[0], result);\n'), raw);
});

test("a session window's pin is its own, while a tool window's is remembered for the next", () => {
  // main.js's set-window-on-top (app/window-pin.ts), run against a stubbed window
  // whose kind is `kind`: a tool window of that kind, a session's, or none.
  const saved = [];
  const pinned = [];
  let kind = null;
  const handlers = {};
  const ipcMain = { handle: (channel, fn) => { handlers[channel] = fn; } };
  const sender = {};
  const page = { isDestroyed: () => false, webContents: sender };
  const windowPin = require(srcPaths.file('src/main/app/window-pin.ts')).createWindowPin(() => ({
    toolWindows: new Map(kind && kind !== 'session' ? [[kind, page]] : []),
    projectWindows: new Map(), compareWindows: new Set(), fileWindows: new Set(), viewerFileWindows: new Set(),
    webWindows: new Map(), commandsWindows: new Map(),
    sessionWindows: { isSessionWindow: () => kind === 'session' },
    BrowserWindow: { fromWebContents: () => ({ setAlwaysOnTop: (on) => pinned.push(on) }) },
    saveToolWindowSettings: (name, settings) => saved.push([name, settings.onTop]),
  }));
  ipcMain.handle('set-window-on-top', windowPin.setWindowOnTop);
  const pin = (windowKind, on) => { kind = windowKind; return handlers['set-window-on-top']({ sender }, on); };
  assert.equal(pin('session', true), true);
  assert.equal(pin('stats', true), true);
  assert.equal(pin(null, true), false, 'the main window has no pin');
  assert.deepEqual(pinned, [true, true]);
  assert.deepEqual(saved, [['stats', true]]);
});
