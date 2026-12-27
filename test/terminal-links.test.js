// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { Terminal } = require('@xterm/xterm');
// The TypeScript source itself, which the terminal ships (the classic copy is generated from it for the page tests).
const { findFileReferences, createFileLinkProvider, createLinkHandler, createTooltip, formatTarget } = require('../shared/src/terminal-links.ts');

test('detection supports full Linux/macOS and Windows paths, home paths, quoting and locations', () => {
  const text = 'Saved to /work/daily.md. See (/work/app.js:12:3), `~/My Report.md` and [notes](</work/My Notes.md>).';
  const matches = findFileReferences(text);
  assert.deepEqual(
    matches.map((m) => m.reference),
    ['/work/daily.md', '/work/app.js:12:3', '~/My Report.md', '/work/My Notes.md'],
  );
  for (const match of matches) assert.equal(text.slice(match.start, match.end), match.reference);
  assert.deepEqual(
    findFileReferences('Open C:\\work\\file.ts:2 or ~\\notes.md or /work/a(b).js.').map((m) => m.reference),
    ['C:\\work\\file.ts:2', '~\\notes.md', '/work/a(b).js'],
  );
});

test('relative references are detected but web URLs, emails and unsupported schemes are excluded', () => {
  assert.deepEqual(
    findFileReferences('plan.md plan.txt ./plan.md ../plan.md src/app.js README:3 [plan](plan.md)').map((m) => m.reference),
    ['plan.md', 'plan.txt', './plan.md', '../plan.md', 'src/app.js', 'README:3', 'plan.md'],
  );
  assert.deepEqual(findFileReferences('https://example.com/path/file.md user@example.com javascript:alert(1) --config=/work/file.md ordinary prose'), []);
  assert.deepEqual(
    findFileReferences('vscode://file/tmp/app.js:2 file:///tmp/app.js').map((m) => m.reference),
    ['vscode://file/tmp/app.js:2', 'file:///tmp/app.js'],
  );
});

function setup(t, cols = 80) {
  const terminal = new Terminal({ cols, rows: 8, allowProposedApi: true });
  const session = { sessionId: 'session-one', projectPath: '/wrong/project' };
  const calls = [],
    opened = [],
    tooltips = [];
  const dependencies = {
    getSession: () => session,
    resolve: async (references) => {
      calls.push(references);
      return references.map((reference) => (reference.includes('missing') ? null : { filePath: reference }));
    },
    openFile: (...args) => opened.push(args),
    showTooltip: (_event, text) => tooltips.push(text),
    hideTooltip: () => tooltips.push(null),
  };
  const provider = createFileLinkProvider(terminal, dependencies);
  t.after(() => {
    provider.dispose();
    terminal.dispose();
  });
  return { terminal, session, calls, opened, tooltips, dependencies, provider, write: (text) => new Promise((resolve) => terminal.write(text, resolve)), links: (y) => new Promise((resolve) => provider.provideLinks(y, resolve)) };
}

test('wrapped absolute paths have one range and display the exact destination on hover', async (t) => {
  const s = setup(t, 18);
  await s.write('Saved to /work/daily-runs/2026-09-09.md.');
  const [link] = await s.links(1);
  assert.equal(link.text, '/work/daily-runs/2026-09-09.md');
  assert.deepEqual(link.range, { start: { x: 10, y: 1 }, end: { x: 3, y: 3 } });
  assert.deepEqual((await s.links(2))[0].range, link.range);
  assert.equal(s.calls.length, 1);
  link.hover({});
  assert.equal(s.tooltips.at(-1), '/work/daily-runs/2026-09-09.md');
  s.session.sessionId = 'real-codex-id';
  s.session.projectPath = '/another/folder';
  link.activate();
  assert.deepEqual(s.opened[0], ['real-codex-id', '/work/daily-runs/2026-09-09.md', { filePath: '/work/daily-runs/2026-09-09.md' }]);
  assert.equal(s.tooltips.at(-1), null);
});

test('link ranges use display cells for wide and combining characters', async (t) => {
  const s = setup(t);
  await s.write('測 e\u0301 /src/app.js');
  assert.deepEqual((await s.links(1))[0].range, { start: { x: 6, y: 1 }, end: { x: 16, y: 1 } });
  const wrapped = setup(t, 10);
  await wrapped.write('prefix: /測/file.md');
  const [link] = await wrapped.links(2);
  assert.equal(link.text, '/測/file.md');
  assert.deepEqual(link.range, { start: { x: 9, y: 1 }, end: { x: 10, y: 2 } });
});

test('relative files are checked on hover and missing full paths are not linked', async (t) => {
  const s = setup(t);
  await s.write('plan.md plan.txt ./plan.md');
  assert.equal(s.calls.length, 0, 'writing terminal output does not resolve files');
  assert.equal((await s.links(1)).length, 3);
  assert.equal(s.calls.length, 1);
  await s.write('\r\n/missing.md\r\n/work/notes.md');
  assert.deepEqual(await s.links(2), []);
  assert.equal((await s.links(3))[0].text, '/work/notes.md');
});

test('ambiguous relative links open a labeled chooser without opening either file first', async (t) => {
  const s = setup(t);
  const choices = [
    { filePath: '/session/plan.md', label: 'Session working directory', line: 3, column: 1 },
    { filePath: '/project/plan.md', label: 'Project folder', line: 3, column: 1 },
  ];
  let choose;
  let context = { cwd: '/session' };
  let calls = 0;
  const dependencies = {
    ...s.dependencies,
    getContext: () => context,
    resolve: async () => {
      calls++;
      return [{ choices }];
    },
    chooseFile: (_event, found, open) => {
      assert.deepEqual(found, choices);
      choose = open;
    },
  };
  const provider = createFileLinkProvider(s.terminal, dependencies);
  t.after(() => provider.dispose());
  await s.write('plan.md:3');
  const links = () => new Promise((resolve) => provider.provideLinks(1, resolve));
  const [link] = await links();
  await links();
  assert.equal(calls, 1, 'hover checks are cached');
  link.hover({});
  assert.match(s.tooltips.at(-1), /Session working directory: \/session\/plan.md:3:1/);
  link.activate({ clientX: 10, clientY: 20 });
  assert.equal(s.opened.length, 0);
  choose(choices[1]);
  assert.deepEqual(s.opened[0], ['session-one', '/project/plan.md', choices[1]]);
  context = { cwd: '/changed' };
  await links();
  assert.equal(calls, 2, 'a directory change bypasses cached resolutions');
  const handler = createLinkHandler(dependencies);
  await handler.activate({}, 'plan.md:3');
  assert.equal(s.opened.length, 1);
  choose(choices[0]);
  assert.equal(s.opened[1][1], '/session/plan.md');
  choose({ label: 'A choice with no path' });
  assert.equal(s.opened.length, 2, 'it opens nothing');
  handler.dispose();
});

test('late validation cannot link replaced output or revive a disposed provider', async (t) => {
  const s = setup(t);
  let finish;
  s.dependencies.resolve = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const provider = createFileLinkProvider(s.terminal, s.dependencies);
  t.after(() => provider.dispose());
  await s.write('/work/notes.md');
  const pending = new Promise((resolve) => provider.provideLinks(1, resolve));
  await new Promise((resolve) => setImmediate(resolve));
  await s.write('\r\x1b[2K/work/changed.txt');
  finish([{ filePath: '/work/notes.md' }]);
  assert.deepEqual(await pending, []);
  const closing = new Promise((resolve) => provider.provideLinks(1, resolve));
  await new Promise((resolve) => setImmediate(resolve));
  provider.dispose();
  finish([{ filePath: '/work/changed.txt' }]);
  assert.deepEqual(await closing, []);
});

test('OSC file links share the resolved hover target with clicks and web links stay external', async () => {
  const calls = [],
    tooltips = [];
  const session = { sessionId: 'claude', projectPath: '/wrong/folder' };
  const handler = createLinkHandler({
    getSession: () => session,
    resolve: async (references) => {
      calls.push(['resolve', references]);
      return [{ filePath: '/project/plan.md', line: 12, column: 3 }];
    },
    openFile: (...args) => calls.push(['file', ...args]),
    openExternal: (uri) => calls.push(['web', uri]),
    showTooltip: (_event, text) => tooltips.push(text),
    hideTooltip() {},
  });
  const uri = 'vscode://file/project/plan.md:12:3';
  await handler.hover({}, uri);
  assert.equal(tooltips.at(-1), '/project/plan.md:12:3');
  session.sessionId = 'rekeyed';
  await handler.activate({}, uri);
  assert.deepEqual(calls.at(-1), ['file', 'rekeyed', '/project/plan.md', { filePath: '/project/plan.md', line: 12, column: 3 }]);
  assert.equal(calls.filter((c) => c[0] === 'resolve').length, 1);
  await handler.hover({}, 'https://example.com');
  assert.equal(tooltips.at(-1), 'https://example.com');
  await handler.activate({}, 'https://example.com');
  assert.deepEqual(calls.at(-1), ['web', 'https://example.com']);
  await handler.activate({}, 'plan.md');
  assert.equal(calls.at(-1)[0], 'file', 'relative OSC targets use the same resolver');
  const before = calls.length;
  await handler.activate({}, 'command:do-something');
  assert.equal(calls.length, before);
  handler.dispose();
});

test('asynchronous OSC hover cannot leave a tooltip after leaving, clicking or disposal', async () => {
  const shown = [];
  let finish;
  const handler = createLinkHandler({
    getSession: () => ({ sessionId: 'one' }),
    resolve: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    openFile() {},
    openExternal() {},
    hideTooltip() {},
    showTooltip: (_event, text) => shown.push(text),
  });
  const hover = handler.hover({}, 'file:///project/plan.md');
  await new Promise((resolve) => setImmediate(resolve));
  handler.leave();
  finish([{ filePath: '/project/plan.md' }]);
  await hover;
  assert.deepEqual(shown, []);
  const next = handler.hover({}, 'file:///project/other.md');
  await new Promise((resolve) => setImmediate(resolve));
  handler.dispose();
  finish([{ filePath: '/project/other.md' }]);
  await next;
  assert.deepEqual(shown, []);
});

test('unavailable OSC file targets have a tooltip but do not open a guessed path', async () => {
  let shown;
  const handler = createLinkHandler({
    getSession: () => ({ sessionId: 'one' }),
    resolve: async () => [null],
    openFile() {
      assert.fail('Must not open an unavailable target');
    },
    openExternal() {},
    hideTooltip() {},
    showTooltip: (_event, text) => {
      shown = text;
    },
  });
  await handler.hover({}, 'file:///missing/plan.md');
  assert.equal(shown, 'File unavailable: file:///missing/plan.md');
  await handler.activate({}, 'file:///missing/plan.md');
  handler.dispose();
});

test('apostrophes in prose do not swallow full paths, and scoped package paths work', () => {
  assert.deepEqual(
    findFileReferences("It's saved in /work/app.js, isn't it?").map((m) => m.reference),
    ['/work/app.js'],
  );
  assert.deepEqual(
    findFileReferences('See /work/node_modules/@scope/pkg/index.js.').map((m) => m.reference),
    ['/work/node_modules/@scope/pkg/index.js'],
  );
});

test('a row the buffer lacks, prose with no file in it and a disposed provider link nothing', async (t) => {
  const s = setup(t);
  await s.write('just some words here');
  assert.deepEqual(await s.links(1), []);
  assert.equal(s.calls.length, 0, 'a line with no file reference is not resolved');
  assert.deepEqual(await s.links(99), [], 'a row the buffer does not have');
  await s.write('\r\n/work/notes.md');
  assert.equal((await s.links(2)).length, 1);
  s.provider.dispose();
  assert.deepEqual(await s.links(2), []);
  assert.equal(s.tooltips.at(-1), null, 'disposing hides the tooltip');
});

test('the provider keeps the answers of the last 128 lines for 1.5 seconds', async (t) => {
  const s = setup(t);
  await s.write(Array.from({ length: 140 }, (_, i) => `/work/file-${i}.md`).join('\r\n'));
  for (let y = 1; y <= 140; y++) assert.equal((await s.links(y)).length, 1);
  assert.equal(s.calls.length, 140);
  await s.links(140);
  assert.equal(s.calls.length, 140, 'a recent answer is kept');
  await s.links(1);
  assert.equal(s.calls.length, 141, 'the oldest one was dropped');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  await s.links(140);
  assert.equal(s.calls.length, 141);
  now += 2000;
  await s.links(140);
  assert.equal(s.calls.length, 142, 'an answer older than 1.5 seconds is asked again');
});

test('a resolver that fails leaves the line without links, and one that answers nothing too', async (t) => {
  const s = setup(t);
  await s.write('/work/a.md');
  const failing = createFileLinkProvider(s.terminal, {
    ...s.dependencies,
    resolve: async () => {
      throw new Error('gone');
    },
  });
  const silent = createFileLinkProvider(s.terminal, { ...s.dependencies, resolve: async () => null });
  t.after(() => {
    failing.dispose();
    silent.dispose();
  });
  for (const provider of [failing, silent]) assert.deepEqual(await new Promise((resolve) => provider.provideLinks(1, resolve)), []);
});

test('the file link handler keeps the answers of the last 64 files for 1.5 seconds, and a long address is no file', async (t) => {
  const calls = [],
    shown = [];
  const handler = createLinkHandler({
    getSession: () => ({ sessionId: 'one' }),
    resolve: async (references) => {
      calls.push(references[0]);
      return [{ filePath: references[0], line: 7 }];
    },
    openFile() {},
    openExternal() {},
    hideTooltip() {},
    showTooltip: (_event, text) => shown.push(text),
  });
  t.after(() => handler.dispose());
  for (let i = 0; i < 70; i++) await handler.hover({}, `file:///work/f${i}.md`);
  assert.equal(calls.length, 70);
  await handler.hover({}, 'file:///work/f69.md');
  assert.equal(calls.length, 70, 'a recent answer is kept');
  await handler.hover({}, 'file:///work/f0.md');
  assert.equal(calls.length, 71, 'the oldest one was dropped');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  await handler.hover({}, 'file:///work/f0.md');
  assert.equal(calls.length, 71);
  now += 2000;
  await handler.hover({}, 'file:///work/f0.md');
  assert.equal(calls.length, 72, 'an answer older than 1.5 seconds is asked again');
  const before = shown.length;
  await handler.hover({}, `/${'a'.repeat(5000)}`);
  assert.equal(shown.length, before, 'an address past 4096 characters is no file, so there is nothing to show');
});

test('a disposed file link handler neither hovers nor opens anything', async () => {
  const shown = [];
  const handler = createLinkHandler({
    getSession: () => ({ sessionId: 'one' }),
    resolve: async () => [{ filePath: '/work/a.md' }],
    openFile() {
      assert.fail('Must not open after disposal');
    },
    openExternal() {},
    hideTooltip() {},
    showTooltip: (_event, text) => shown.push(text),
  });
  handler.dispose();
  await handler.hover({}, 'file:///work/a.md');
  await handler.activate({}, 'file:///work/a.md');
  assert.deepEqual(shown, []);
});

test('a target is shown as its path with its line and column, and a choice list by label', () => {
  assert.equal(formatTarget({ filePath: '/a.md' }), '/a.md');
  assert.equal(formatTarget({ filePath: '/a.md', line: 4 }), '/a.md:4');
  assert.equal(formatTarget({ filePath: '/a.md', line: 4, column: 2 }), '/a.md:4:2');
  assert.equal(
    formatTarget({
      choices: [
        { label: 'one', filePath: '/a.md', line: 1 },
        { label: 'two', filePath: '/b.md' },
      ],
    }),
    'one: /a.md:1\ntwo: /b.md',
  );
});

test('the tooltip sits by the pointer, flips above it at the bottom, and goes away when hidden or disposed', () => {
  const placed = [];
  const makeContainer = ({ connected = true, inner = null } = {}) => {
    const element = {
      className: '',
      textContent: null,
      style: { left: '', top: '' },
      attributes: {},
      removed: 0,
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      remove() {
        this.removed++;
      },
      getBoundingClientRect: () => ({ width: 100, height: 30 }),
    };
    const parent = { appendChild: (node) => placed.push(node) };
    return {
      element,
      container: {
        isConnected: connected,
        ownerDocument: { defaultView: { innerWidth: 400, innerHeight: 200 }, createElement: () => element },
        querySelector: () => inner,
        appendChild: parent.appendChild,
      },
    };
  };
  const { element, container } = makeContainer();
  const tooltip = createTooltip(container);
  tooltip.show({ clientX: 50, clientY: 40 }, 'hello');
  assert.deepEqual([element.className, element.textContent, element.attributes.role, element.style.left, element.style.top], ['xterm-hover terminal-link-tooltip', 'hello', 'tooltip', '62px', '60px']);
  assert.equal(placed.length, 1);
  tooltip.show({ clientX: 390, clientY: 190 }, 'again');
  assert.equal(element.removed, 1, 'the one shown before goes first');
  assert.deepEqual([element.style.left, element.style.top], ['292px', '148px'], 'kept inside the window, above the pointer');
  tooltip.hide();
  tooltip.hide();
  assert.equal(element.removed, 2);
  const inner = [];
  const nested = makeContainer({ inner: { appendChild: (node) => inner.push(node) } });
  createTooltip(nested.container).show({ clientX: 0, clientY: 0 }, 'inside xterm');
  assert.equal(inner.length, 1, 'it goes into the .xterm element when there is one');
  assert.equal(nested.element.style.left, '12px');
  const off = makeContainer({ connected: false });
  createTooltip(off.container).show({ clientX: 0, clientY: 0 }, 'nobody sees it');
  assert.equal(off.element.textContent, null, 'a container that is not in the page shows nothing');
  tooltip.dispose();
  tooltip.show({ clientX: 0, clientY: 0 }, 'after');
  assert.equal(placed.length, 2, 'a disposed tooltip shows nothing');
});
