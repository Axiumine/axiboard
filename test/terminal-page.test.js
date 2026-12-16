// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's terminals, as index.html runs them (testing/terminal-page.js):
// what creating, showing, moving, feeding and closing a terminal does to xterm
// (a fake that logs), to window.api and to the page; the WebGL budget and its
// fallback, the zoom, the links and the colours. Each case's log is a golden
// (test/__goldens__/terminals/), written from the legacy classic scripts
// before they became the TypeScript of src/renderer/terminal: the same input
// must give the same log.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTerminalPage } = require('../testing/terminal-page');
const { expectGolden } = require('../testing/golden/goldens');

const DIR = path.join(__dirname, '__goldens__', 'terminals');
const golden = (name, value) => expectGolden(name, value, { dir: DIR });

const S1 = { sessionId: 's1', projectPath: '/work/app', type: 'claude' };
const S2 = { sessionId: 's2', projectPath: '/work/app', type: 'claude' };
const RAW = { sessionId: 't1', projectPath: '/work/app', projectId: 'p1', type: 'terminal', modified: '2026-01-02T00:00:00.000Z' };
const THEME = { background: '#101010', foreground: '#eeeeee', cursor: '#ff0000' };

function page(opts) {
  const p = loadTerminalPage(opts);
  test.after?.(() => p.close());
  return p;
}

/** Creates the session's terminal as app.js does: in sessionMap, then createTerminalEntry. */
function create(p, session) {
  p.run('sessionMap').set(session.sessionId, session);
  return p.window.createTerminalEntry(session);
}

const html = el => el.outerHTML;

test('the globals the page gets from the terminal scripts', () => {
  const p = page();
  const names = [
    'isMac', 'ESC_SYNC_START', 'ESC_SYNC_END', 'SYNC_BUFFER_TIMEOUT', 'terminalWriteBuffers', 'TERMINAL_THEME',
    'DEFAULT_TERMINAL_THEME', 'appTerminalTheme', 'getTerminalTheme', 'terminalContrast',
    'terminalFontSize', 'terminalInitialRows', 'setTerminalFontSize', 'clampTerminalFontSize', 'createZoomWheelListener', 'createTerminalZoomAddon',
    'isAtBottom', 'safeFit', 'fitAndScroll', 'forgetTerminalHistory', 'persistedTerminalSessions', 'persistTerminalSession',
    'forgetPersistedTerminalSession', 'rekeyTerminalHistory', 'flushTerminalBuffer', 'scheduleFlush', 'createTerminalEntry',
    'wasIntentionalExit', 'destroySession', 'showSession', 'setupDragAndDrop',
  ];
  const kinds = Object.fromEntries(names.map(name => [name, p.run(`typeof ${name}`)]));
  const values = p.run('({ isMac, ESC_SYNC_START, ESC_SYNC_END, SYNC_BUFFER_TIMEOUT, size: terminalWriteBuffers.size, buffersIsMap: terminalWriteBuffers instanceof Map })');
  golden('globals', { kinds, values: { ...values }, gpu: Object.keys(p.window.terminalGpu).sort(), log: p.take() });
});

test('the globals on another platform', () => {
  const p = page({ platform: 'linux' });
  assert.equal(p.run('isMac'), false);
  assert.equal(p.run('terminalContrast()'), 1);
});

test('creating a terminal', () => {
  const p = page();
  p.take();
  const entry = create(p, S1);
  const terminal = entry.terminal;
  golden('create', {
    log: p.take(),
    html: html(entry.element),
    entryKeys: Object.keys(entry).sort(),
    options: Object.keys(terminal.options).sort(),
    linkHandler: Object.keys(terminal.options.linkHandler).sort(),
    unicode: terminal.unicode.activeVersion,
    background: entry.element.style.backgroundColor,
    open: [...p.run('openSessions').keys()],
    inTerminals: entry.element.parentNode === p.document.getElementById('terminals'),
    gpuActive: p.window.terminalGpu.active(),
  });
});

test('a terminal restores the saved history unless its PTY still lives', () => {
  const saved = JSON.stringify({ s1: { text: 'one\ntwo \x1b[31m', savedAt: 5 }, s2: { text: 'other', savedAt: 6 } });
  const p = page({ storage: { 'terminalHistory.v1': saved } });
  p.run("activePtyIds.add('s2')");
  p.take();
  const one = create(p, S1);
  const two = create(p, S2);
  golden('restore-history', { log: p.take().filter(e => /write/.test(e[0])), one: !!one.historyRestored, two: !!two.historyRestored });
});

test('input, size and title of a terminal', () => {
  const p = page();
  const entry = create(p, S1);
  p.run("activeSessionId = 's1'");
  p.take();
  entry.terminal.type('ls\r');
  entry.terminal.type('\x1b[I');
  entry.terminal.type('\x1b[O');
  entry.terminal.resize(90, 20);
  entry.shadow = true;
  entry.terminal.resize(91, 21);
  entry.shadow = false;
  entry.terminal.title('vim');
  p.run("activeSessionId = 'other'");
  entry.terminal.title('bash');
  entry.session = { ...entry.session, sessionId: 's1-real' };
  entry.terminal.type('x');
  golden('io', { log: p.take(), ptyTitle: entry.ptyTitle });
});

test('OSC 52 and OSC 7', async () => {
  const p = page();
  const entry = create(p, S1);
  p.take();
  const osc = entry.terminal.osc;
  const out = [osc[52]('c;aGVsbG8='), osc[52]('c;?'), osc[52](''), osc[52]('c;%%%'), osc[7]('file://host/work/app/sub%20dir'), osc[7]('http://x/y'), osc[7]('file:///C:/win/path')];
  await p.settle();
  golden('osc', { out, cwd: entry.cwd, log: p.take() });
});

for (const platform of ['darwin', 'linux']) {
  test(`the key bindings (${platform})`, () => {
    const p = page({ platform });
    const entry = create(p, S1);
    p.take();
    const t = entry.terminal;
    const mod = platform === 'darwin' ? { metaKey: true } : { ctrlKey: true };
    const results = [];
    const press = (name, event) => results.push([name, t.key(event), p.take()]);
    press('find', { key: 'f', ...mod });
    press('find up', { key: 'f', type: 'keyup', ...mod });
    press('grid', { key: 'g', shiftKey: true, ...mod });
    press('line start', { key: 'ArrowLeft', ...mod });
    press('line end', { key: 'ArrowRight', ...mod });
    p.run('gridViewActive = true');
    press('line start in grid', { key: 'ArrowLeft', ...mod });
    p.run('gridViewActive = false');
    press('nav', { key: ']', shiftKey: true, metaKey: true });
    press('shift enter', { key: 'Enter', shiftKey: true });
    press('shift enter up', { key: 'Enter', shiftKey: true, type: 'keyup' });
    press('ctrl enter', { key: 'Enter', ctrlKey: true });
    press('ctrl v', { key: 'v', ctrlKey: true });
    press('ctrl c no selection', { key: 'c', ctrlKey: true });
    t.selection = 'picked';
    press('ctrl c selection', { key: 'c', ctrlKey: true });
    press('space', { key: ' ' });
    press('space composing', { key: ' ', isComposing: true });
    press('space 229', { key: ' ', keyCode: 229 });
    press('letter', { key: 'a' });
    const textarea = entry.element.querySelector('.xterm-helper-textarea');
    const keydown = init => {
      const event = new p.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      textarea.dispatchEvent(event);
      return event.defaultPrevented;
    };
    results.push(['textarea', [keydown({ key: 'Enter', shiftKey: true }), keydown({ key: 'Enter', ctrlKey: true }), keydown({ key: 'Enter' }), keydown({ key: 'Enter', shiftKey: true, metaKey: true })]]);
    golden(`keys-${platform}`, results);
  });
}

test('the app\'s shortcuts stay out of the terminal', () => {
  const p = page();
  const t = create(p, S1).terminal;
  p.take();
  const sent = (code, over = {}) => t.key({ key: code.slice(-1), code, metaKey: true, shiftKey: true, ...over }).result;
  assert.deepEqual([sent('KeyK'), sent('KeyP'), sent('KeyJ'), sent('KeyN'), sent('KeyN', { shiftKey: false })], [false, false, false, false, false]);
  assert.deepEqual([sent('KeyQ'), sent('KeyK', { metaKey: false, shiftKey: false })], [true, true]);
  assert.deepEqual(p.take(), []);
});

for (const themed of [false, true]) {
  test(`the search bar${themed ? ' (app theme)' : ''}`, async () => {
    const p = page({ appTheme: themed ? THEME : null });
    const entry = create(p, S1);
    p.take();
    const W = p.window;
    const bar = entry.element.querySelector('.terminal-search-bar');
    const input = bar.querySelector('.terminal-search-input');
    // The field is React's: its value goes in through the native setter, the events bubble to the root.
    const type = value => {
      Object.getOwnPropertyDescriptor(W.HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new W.Event('input', { bubbles: true }));
    };
    const key = (k, init = {}) => input.dispatchEvent(new W.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
    const option = name => bar.querySelector(`.cm-find-opt[data-opt="${name}"]`);
    const steps = [];
    const step = async name => {
      await p.settle();
      const count = bar.querySelector('.terminal-search-count');
      const on = [...bar.querySelectorAll('.cm-find-opt.on')].map(b => b.dataset.opt);
      steps.push([name, bar.style.display, input.value, count.textContent, count.title, on, bar.classList.contains('is-invalid'), p.take()]);
    };
    entry.terminal.selection = 'needle';
    entry.terminal.key({ key: 'f', metaKey: true });
    await step('opened with selection');
    type('abc');
    await step('typed');
    key('Enter');
    key('Enter', { shiftKey: true });
    await step('enter, shift enter');
    bar.querySelector('.terminal-search-next').click();
    bar.querySelector('.terminal-search-prev').click();
    await step('buttons');
    option('matchCase').click();
    option('wholeWord').click();
    option('isRegex').click();
    await step('match case, whole word, regex');
    type('a(');
    await step('invalid regular expression');
    key('r', { code: 'KeyR', altKey: true });
    await step('alt r: not a regex');
    type('none');
    await step('no results');
    type('');
    await step('cleared');
    key('Escape');
    await step('escape');
    entry.openSearchBar();
    await step('opened again');
    bar.querySelector('.terminal-search-close').click();
    await step('close button');
    golden(`search${themed ? '-themed' : ''}`, steps);
  });
}

test('links: web, file, a choice of files, hover', async () => {
  const p = page({
    results: {
      resolveTerminalFiles: refs => refs.map(ref => (ref === 'a.js'
        ? { choices: [{ label: 'app', filePath: '/work/app/a.js', line: 3 }, { label: 'lib', filePath: '/work/lib/a.js' }] }
        : ref === 'b.js' ? { filePath: '/work/app/b.js', line: 2, column: 4 } : null)),
    },
    stubs: { projectForSession: session => ({ project: { root: '/work', folders: [{ path: '/work/lib' }] } }) },
  });
  const entry = create(p, S1);
  entry.cwd = '/work/app/sub';
  p.take();
  const handler = entry.terminal.options.linkHandler;
  const steps = [];
  const step = async name => { await p.settle(); steps.push([name, p.take(), p.document.querySelector('.terminal-link-tooltip')?.textContent ?? null]); };
  await handler.activate({ clientX: 5, clientY: 6 }, 'https://example.com/x');
  await step('web');
  await handler.activate({ clientX: 5, clientY: 6 }, 'b.js');
  await step('file');
  await handler.activate({ clientX: 7, clientY: 8 }, 'a.js');
  await step('choice');
  const menu = p.document.querySelector('.ctx-menu');
  steps.push(['menu', menu.outerHTML, menu.className, p.document.activeElement === menu.querySelector('.ctx-item')]);
  const row = menu.querySelectorAll('.ctx-item')[1];
  row.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true }));
  await step('chosen by key');
  await handler.hover({ clientX: 1, clientY: 2 }, 'b.js');
  await step('hover');
  handler.leave();
  await step('leave');
  await handler.hover({ clientX: 1, clientY: 2 }, 'missing.txt');
  await step('hover unavailable');
  entry.element.dispatchEvent(new p.window.Event('mouseleave'));
  await step('mouseleave');
  golden('links', steps);
});

test('showing a session in the single view, and moving its terminal', () => {
  const p = page();
  const one = create(p, S1);
  const two = create(p, S2);
  two.element.classList.add('visible');
  p.take();
  p.window.showSession('s1');
  const shown = p.take();
  p.flushFrames();
  const fitted = p.take();
  // Moved elsewhere (a tile, a card): fitted again once it has its new size.
  const host = p.document.createElement('div');
  p.document.body.appendChild(host);
  host.appendChild(one.element);
  p.window.fitAndScroll(one);
  p.flushFrames();
  const moved = p.take();
  // Away from the bottom: fitted, not scrolled.
  one.terminal.buffer.active.viewportY = 3;
  one.terminal.buffer.active.baseY = 9;
  p.window.fitAndScroll(one);
  p.flushFrames();
  const scrolledUp = p.take();
  // Taken out of the page before its frame: nothing.
  p.window.fitAndScroll(one);
  one.element.remove();
  p.flushFrames();
  const detached = p.take();
  // A fit with no room: xterm's own fit.
  host.appendChild(one.element);
  one.fitAddon.dims = { cols: 10, rows: 1 };
  p.window.safeFit(one);
  const small = p.take();
  golden('show-single', {
    shown, fitted, moved, scrolledUp, detached, small,
    classes: [one.element.className, two.element.className],
    placeholder: p.document.getElementById('placeholder').style.display,
    active: [...p.document.querySelectorAll('.session-item.active')].map(el => el.dataset.sessionId),
    sameTerminal: p.entry('s1').terminal === one.terminal,
  });
});

test('showing a session in the grid', () => {
  const p = page();
  create(p, S1);
  create(p, S2);
  p.run('gridViewActive = true');
  p.take();
  p.window.showSession('s1');
  const first = p.take();
  p.flushFrames();
  const frames = p.take();
  p.window.showSession('s1');
  const again = p.take();
  p.window.showSession('missing');
  const missing = p.take();
  golden('show-grid', { first, frames, again, missing, count: p.document.getElementById('grid-viewer-count').textContent });
});

test('write buffering and the saved history', () => {
  const p = page();
  const entry = create(p, S1);
  p.run("activeSessionId = 's1'");
  entry.terminal.buffer.active = {
    viewportY: 5, baseY: 5, length: 3,
    getLine: i => [{ translateToString: () => 'first', isWrapped: false }, { translateToString: () => 'second', isWrapped: false }, { translateToString: () => ' more', isWrapped: true }][i],
  };
  p.take();
  p.run(`terminalWriteBuffers.set('s1', { chunks: ['a', 'b'], syncDepth: 0, rafId: requestAnimationFrame(() => {}), timerId: setTimeout(() => {}, 500) })`);
  p.window.flushTerminalBuffer('s1');
  const atBottom = p.take();
  entry.terminal.buffer.active.viewportY = 2;
  p.run(`terminalWriteBuffers.set('s1', { chunks: ['c'], syncDepth: 0, rafId: 0, timerId: 0 })`);
  p.window.flushTerminalBuffer('s1');
  const scrolledUp = p.take();
  p.run("activeSessionId = 's2'");
  p.run(`terminalWriteBuffers.set('s1', { chunks: ['d'], syncDepth: 0, rafId: 0, timerId: 0 })`);
  p.window.flushTerminalBuffer('s1');
  const inactive = p.take();
  p.window.flushTerminalBuffer('none');
  p.run(`terminalWriteBuffers.set('gone', { chunks: ['e'], syncDepth: 0, rafId: 0, timerId: 0 })`);
  p.window.flushTerminalBuffer('gone');
  const unknown = { log: p.take(), left: p.run('terminalWriteBuffers.size') };
  p.run(`(() => { const buf = { chunks: ['f'], syncDepth: 0, rafId: 0, timerId: 0 }; terminalWriteBuffers.set('s1', buf); scheduleFlush('s1', buf); scheduleFlush('s1', buf); })()`);
  p.flushFrames();
  const scheduled = p.take();
  const beforeSave = p.storage();
  p.tick(1200);
  const saved = p.storage();
  p.window.rekeyTerminalHistory('s1', 's1-real');
  const rekeyed = p.storage();
  p.window.forgetTerminalHistory('s1-real');
  golden('flush', { atBottom, scrolledUp, inactive, unknown, scheduled, beforeSave, saved, rekeyed, forgotten: p.storage() });
});

test('destroying a session', () => {
  const p = page({ storage: { 'terminalHistory.v1': JSON.stringify({ s1: { text: 'x', savedAt: 1 }, t1: { text: 'y', savedAt: 2 } }) } });
  const one = create(p, S1);
  p.see(one.element, true);
  p.run("gridCards.set('s1', (() => { const card = document.createElement('div'); card.className = 'grid-card'; document.body.appendChild(card); return card; })())");
  p.window.persistTerminalSession(RAW);
  const raw = create(p, RAW);
  p.take();
  p.window.destroySession('s1');
  const destroyed = p.take();
  const after = { open: [...p.run('openSessions').keys()], cards: p.run('gridCards.size'), inPage: one.element.isConnected, gpu: p.window.terminalGpu.active(), storage: p.storage() };
  p.window.destroySession('t1', { preserveHistory: true, forgetPersisted: false });
  const kept = { log: p.take(), storage: p.storage() };
  p.window.persistTerminalSession(RAW);
  p.window.destroySession('t1');
  const forgotten = { log: p.take(), storage: p.storage(), persisted: p.window.persistedTerminalSessions() };
  p.window.destroySession('never');
  golden('destroy', { destroyed, after, kept, forgotten, never: p.take(), rawTerminal: raw.terminal.__fake });
});

test('the WebGL budget: on screen only, at most ten, focus, context loss, held, re-keyed', () => {
  const p = page();
  const entries = [];
  for (let i = 1; i <= 12; i++) entries.push(create(p, { sessionId: `g${i}`, projectPath: '/work/app', type: 'claude' }));
  p.take();
  const gpu = p.window.terminalGpu;
  const steps = [];
  const step = name => steps.push([name, gpu.active(), p.take()]);
  for (const entry of entries) p.see(entry.element, true);
  step('twelve on screen');
  entries[0].element.dispatchEvent(new p.window.FocusEvent('focusin'));
  step('focus the first');
  p.see(entries[5].element, false);
  step('one goes off screen');
  const webgl = entries[3].terminal.addons.filter(a => /^WebglAddon/.test(a.__fake)).at(-1);
  webgl.loseContext();
  step('context lost');
  p.tick(5000);
  step('retried');
  gpu.hold('g4', true);
  step('held');
  gpu.hold('g4', false);
  step('let go');
  p.emit('onSessionDetected', 'g4', 'g4-real');
  gpu.touch('g4-real');
  step('re-keyed and touched');
  p.emit('onSessionForked', 'g2', 'g2-fork');
  step('forked');
  p.window.destroySession('g4');
  step('destroyed by its old id');
  golden('gpu', steps);
});

test('without WebGL the DOM renderer stays', () => {
  const p = page();
  p.window.WebglAddon.WebglAddon = class { constructor() { throw new Error('no webgl'); } };
  const entry = create(p, S1);
  p.take();
  p.see(entry.element, true);
  golden('gpu-unsupported', { active: p.window.terminalGpu.active(), log: p.take(), console: p.console });
});

test('zoom with the wheel', () => {
  const p = page({ storage: { terminalFontSize: '14' } });
  const one = create(p, S1);
  const two = create(p, S2);
  for (const entry of [one, two]) {
    Object.defineProperty(entry.element, 'clientWidth', { value: 800 });
    Object.defineProperty(entry.element, 'clientHeight', { value: 600 });
  }
  const sizes = { initial: [one.terminal.options.fontSize, one.terminal.options.rows] };
  p.see(one.element.querySelector('.xterm-screen'), true);
  p.see(two.element.querySelector('.xterm-screen'), false);
  p.flushFrames();
  p.take();
  const wheel = init => {
    const event = new p.window.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120, ctrlKey: true, ...init });
    one.element.querySelector('.xterm-screen').dispatchEvent(event);
    return event.defaultPrevented;
  };
  const prevented = [wheel({}), wheel({ ctrlKey: false, metaKey: true }), wheel({ ctrlKey: false })];
  const wheeled = p.take();
  p.flushFrames();
  const applied = p.take();
  sizes.after = [one.terminal.options.fontSize, two.terminal.options.fontSize];
  p.see(two.element.querySelector('.xterm-screen'), true);
  p.flushFrames();
  const shownLater = p.take();
  sizes.later = [one.terminal.options.fontSize, two.terminal.options.fontSize];
  p.window.setTerminalFontSize(99);
  p.flushFrames();
  golden('zoom', { sizes, prevented, wheeled, applied, shownLater, clamped: p.take(), stored: p.storage().terminalFontSize, rows: p.window.terminalInitialRows() });
});

test('colours: the app look, an app theme, and a theme change', () => {
  const own = page();
  const ownTerminal = create(own, S1).terminal;
  const themed = page({ appTheme: THEME });
  const themedTerminal = create(themed, S1).terminal;
  // app.js on app-theme-changed: TERMINAL_THEME = getTerminalTheme(); then each terminal.
  themed.window.AppTheme.terminalPalette = () => ({ background: '#202020', foreground: '#dddddd' });
  themed.run('TERMINAL_THEME = getTerminalTheme();');
  const later = create(themed, S2);
  golden('theme', {
    own: { theme: ownTerminal.options.theme, contrast: ownTerminal.options.minimumContrastRatio, appTerminalTheme: own.run('appTerminalTheme()'), background: own.entry('s1').element.style.backgroundColor },
    themed: { theme: themedTerminal.options.theme, contrast: themedTerminal.options.minimumContrastRatio, background: themed.entry('s1').element.style.backgroundColor },
    changed: { theme: later.terminal.options.theme, background: later.element.style.backgroundColor, global: themed.run('TERMINAL_THEME') },
    sameDefault: own.run('TERMINAL_THEME === DEFAULT_TERMINAL_THEME'),
  });
});

test('dropping files on a terminal', () => {
  const p = page();
  const entry = create(p, S1);
  p.take();
  const fire = (type, files) => {
    const event = new p.window.Event(type, { bubbles: true, cancelable: true });
    event.dataTransfer = { files: files || [], dropEffect: 'none' };
    entry.element.dispatchEvent(event);
    return [type, event.defaultPrevented, event.dataTransfer.dropEffect, entry.element.classList.contains('drag-over')];
  };
  const steps = [fire('dragenter'), fire('dragenter'), fire('dragover'), fire('dragleave'), fire('dragleave'), fire('dragleave'), fire('dragenter'),
    fire('drop', [{ name: 'a b.txt' }, { name: 'c.png' }]), fire('drop', [])];
  golden('drop', { steps, log: p.take() });
});

test('leaving the page keeps the history and the raw terminals', () => {
  const p = page();
  const one = create(p, S1);
  one.terminal.buffer.active = { viewportY: 0, baseY: 0, length: 1, getLine: () => ({ translateToString: () => 'kept', isWrapped: false }) };
  const raw = create(p, RAW);
  const closed = create(p, { ...RAW, sessionId: 't2' });
  closed.closed = true;
  p.take();
  p.window.dispatchEvent(new p.window.Event('beforeunload'));
  golden('beforeunload', { log: p.take(), storage: p.storage(), raw: raw.terminal.__fake });
});

test('intentional exits', () => {
  const p = page();
  const cases = [{ exitCode: 0 }, { exitCode: 0, signal: 15 }, { exitCode: 1 }, { exitCode: 1, userStopped: true }];
  assert.deepEqual(cases.map(c => p.window.wasIntentionalExit(c)), [true, false, false, true]);
});
