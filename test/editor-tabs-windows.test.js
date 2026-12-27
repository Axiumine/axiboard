// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor tabs: the file windows and what the main window does with them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/editor-tabs-rig');

/** The main window with two files of project a open, and a folder of its tree. */
async function mainWithFiles() {
  const files = { '/w/a/notes.txt': 'notes', '/w/a/src/main.js': 'code', '/w/a/old.js': 'old', '/w/a/typed.js': 'typed' };
  const main = setup({ project: true, files });
  const project = main.context.findTreeProject('a');
  await main.openIn('a', 'notes.txt');
  await main.openIn('a', 'src/main.js');
  await main.openIn('a', 'notes.txt');
  main.context.filesState(project).expanded.add('src');
  return { main, project, files };
}

/** Project a's window, sharing the main window's storage. */
function filesWindow({ stored, files, drafts }, tab = 'files') {
  const win = setup({ project: true, stored, files, drafts });
  win.context.PROJECT_WINDOW = { projectId: 'a', tab };
  return win;
}

test("the project's Files window opens on the folder, tree and files the main window shows", async () => {
  const { main, project, files } = await mainWithFiles();
  // Left in the window the last time: one file saved, one with unsaved text.
  const own = (rel) => ({ path: `/w/a/${rel}`, data: { projectId: 'a', root: '/w/a', rel }, used: 9 });
  main.stored.set('editorTabs:project-window:a', JSON.stringify({ files: [own('old.js'), own('typed.js')] }));
  main.drafts.set('/w/a/typed.js', { content: 'more', base: 'typed' });
  const mine = main.stored.get('editorTabs:project:a');
  main.context.leaveFilesViewForWindow(project);

  const win = filesWindow({ stored: main.stored, files, drafts: main.drafts });
  assert.ok(win.context.takeFilesViewFromMain(project));
  assert.deepEqual(win.pathsOf('a'), ['/w/a/notes.txt', '/w/a/src/main.js', '/w/a/typed.js']);
  assert.equal(win.editor('a').tabs.lastUsed().path, '/w/a/notes.txt');
  const tree = win.context.filesState(project, '/w/a');
  assert.deepEqual([...tree.expanded], ['src']);
  assert.equal(tree.selected, 'notes.txt');
  assert.equal(win.context.currentFilesRoot(project), '/w/a');
  assert.equal(main.stored.get('editorTabs:project:a'), mine);
  // Taken once.
  assert.equal(win.context.takeFilesViewFromMain(project), null);
});

test('an open Files window follows the main window, keeping the viewer of a file it has', async () => {
  const { main, project, files } = await mainWithFiles();
  const win = filesWindow({ stored: main.stored, files });
  let drawn = 0;
  win.context.renderOverview = () => {
    drawn++;
  };
  await win.openIn('a', 'old.js');
  await win.openIn('a', 'notes.txt');
  const viewer = win.editor('a').panel;
  main.context.leaveFilesViewForWindow(project);

  const key = 'projectWindowFiles:a';
  win.listeners.storage({ key, newValue: main.stored.get(key) });
  assert.equal(drawn, 1);
  assert.deepEqual(win.pathsOf('a'), ['/w/a/notes.txt', '/w/a/src/main.js']);
  assert.equal(win.editor('a').tabs.tabs[0].panel, viewer);
  assert.equal(win.panels[0].disposed, true);
  assert.equal(main.stored.has(key), false);
});

test("a window on another tab, or opened long after, leaves the main window's view alone", async () => {
  const { main, project, files } = await mainWithFiles();
  main.context.leaveFilesViewForWindow(project);
  const key = 'projectWindowFiles:a';
  assert.equal(filesWindow({ stored: main.stored, files }, 'git').context.takeFilesViewFromMain(project), null);
  assert.equal(main.context.takeFilesViewFromMain(project), null);
  assert.equal(main.stored.has(key), true);

  main.stored.set(key, JSON.stringify({ ...JSON.parse(main.stored.get(key)), at: Date.now() - 120000 }));
  const late = filesWindow({ stored: main.stored, files });
  assert.equal(late.context.takeFilesViewFromMain(project), null);
  assert.equal(main.stored.has(key), false);
});

// --- The right-click menu of a tab ---

const paths = (tabs) => Array.from(tabs, (tab) => tab.path);

/** An editor with a tab for each path, filled and shown in order, over the stand-in viewer. */
function opened(files, setupOptions = {}, tabsOptions = {}) {
  const env = setup(setupOptions);
  const tabs = new env.context.EditorTabs(env.context.document.createElement(), {
    createPanel: (el, _tab, shared) => new env.context.ViewerPanel(el, shared),
    ...tabsOptions,
  });
  const made = files.map((file) => {
    const tab = tabs.add(file);
    tabs.fill(tab, 'text');
    tabs.activate(tab);
    return tab;
  });
  return { ...env, tabs, made };
}

/** The menu's entry of that label. */
const entry = (tabs, tab, label) => tabs.menuItems(tab).find((item) => item.label === label);

test('each close action takes its tabs, and only Close and Close All take a pinned one', () => {
  const { context } = setup();
  const tabs = ['a', 'b', 'c', 'd', 'e'].map((path) => ({ path, pinned: path === 'a' || path === 'd', dirty: path === 'c' }));
  const [a, b, c] = tabs;
  const take = (action, target) => paths(context.editorTabsToClose(tabs, action, target, (tab) => tab.dirty));
  assert.deepEqual(take('close', a), ['a']);
  assert.deepEqual(take('others', b), ['c', 'e']);
  assert.deepEqual(take('right', b), ['c', 'e']);
  assert.deepEqual(take('right', c), ['e']);
  assert.deepEqual(take('right', tabs[4]), []);
  assert.deepEqual(take('saved', c), ['b', 'e']);
  assert.deepEqual(take('all', b), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(take('others', { path: 'gone' }), []);
});

test('a pinned tab moves to the end of the pinned ones, an unpinned one right after them', () => {
  const { context } = setup();
  let tabs = ['a', 'b', 'c', 'd'].map((path) => ({ path, pinned: false }));
  const [a, , c, d] = tabs;
  tabs = Array.from(context.editorTabsAfterPin(tabs, c, true));
  assert.deepEqual(paths(tabs), ['c', 'a', 'b', 'd']);
  tabs = Array.from(context.editorTabsAfterPin(tabs, d, true));
  assert.deepEqual(paths(tabs), ['c', 'd', 'a', 'b']);
  tabs = Array.from(context.editorTabsAfterPin(tabs, c, false));
  assert.deepEqual(paths(tabs), ['d', 'c', 'a', 'b']);
  assert.equal(c.pinned, false);
  assert.equal(a.pinned, false);
});

test('pins are remembered with the open files, shown on the tab, and a new tab opens after them', () => {
  const stored = new Map();
  const {
    tabs,
    made: [a, , c],
  } = opened(['/a', '/b', '/c'], { stored }, { storageKey: 'tabs' });
  tabs.setPinned(c, true);
  assert.deepEqual(paths(tabs.tabs), ['/c', '/a', '/b']);
  assert.ok(tabs.bar.children[0].children.some((child) => child.className === 'editor-tab-pin'));
  assert.ok(!tabs.bar.children[1].children.some((child) => child.className === 'editor-tab-pin'));
  assert.equal(entry(tabs, c, 'Unpin').label, 'Unpin');
  assert.ok(entry(tabs, a, 'Pin'));

  tabs.setPinned(a, true);
  tabs.activate(c);
  tabs.add('/d');
  assert.deepEqual(paths(tabs.tabs), ['/c', '/a', '/d', '/b']);

  const again = setup({ stored });
  const restored = new again.context.EditorTabs(again.context.document.createElement(), { storageKey: 'tabs' });
  assert.deepEqual(
    Array.from(restored.tabs, (t) => [t.path, t.pinned]),
    [
      ['/c', true],
      ['/a', true],
      ['/d', false],
      ['/b', false],
    ],
  );

  restored.mirror([{ path: '/b', pinned: true }, { path: '/c' }]);
  assert.deepEqual(
    Array.from(restored.tabs, (t) => [t.path, t.pinned]),
    [
      ['/b', true],
      ['/c', false],
    ],
  );
});

test('Close Others, Close to the Right and Close Saved leave pinned and, for Close Saved, unsaved tabs open', async () => {
  const first = opened(['/a', '/b', '/c', '/d']);
  first.tabs.setPinned(first.made[0], true);
  await entry(first.tabs, first.made[2], 'Close Others').onClick();
  assert.deepEqual(paths(first.tabs.tabs), ['/a', '/c']);
  assert.equal(first.tabs.active.path, '/c', 'the shown tab went: the clicked one takes its place');

  const second = opened(['/a', '/b', '/c']);
  await entry(second.tabs, second.made[0], 'Close to the Right').onClick();
  assert.deepEqual(paths(second.tabs.tabs), ['/a']);
  assert.equal(entry(second.tabs, second.made[0], 'Close to the Right').disabled, true);
  assert.equal(entry(second.tabs, second.made[0], 'Close Others').disabled, true);

  const third = opened(['/a', '/b', '/c', '/d']);
  third.tabs.setPinned(third.made[3], true);
  third.made[1].panel.type('typed');
  await entry(third.tabs, third.made[0], 'Close Saved').onClick();
  assert.deepEqual(paths(third.tabs.tabs), ['/d', '/b']);
  assert.equal(third.made[1].panel.content, 'typed');
});

test('closing several asks about unsaved tabs first, and Cancel stops there', async () => {
  const {
    tabs,
    made: [a, b, c],
  } = opened(['/a', '/b', '/c']);
  c.panel.type('typed');
  c.panel.answer = 'cancel';
  assert.equal(await tabs.closeSeveral([a, b, c]), false);
  assert.deepEqual(paths(tabs.tabs), ['/a', '/b', '/c']);
  assert.equal(tabs.active, c, 'the tab asked about is the one shown');

  c.panel.answer = 'discard';
  assert.equal(await tabs.closeSeveral([a, c]), true);
  assert.deepEqual(paths(tabs.tabs), ['/b']);
  assert.equal(tabs.active, b);
});

test('closing several reads no neighbor on the way, so a closed tab does not come back', async () => {
  const stored = new Map([['tabs', JSON.stringify({ files: ['/a', '/b', '/c'].map((path) => ({ path })) })]]);
  const env = setup({ stored });
  const asked = [];
  const tabs = new env.context.EditorTabs(env.context.document.createElement(), {
    storageKey: 'tabs',
    createPanel: (el, _tab, shared) => new env.context.ViewerPanel(el, shared),
    onSelect: (tab) => asked.push(tab.path),
  });
  tabs.fill(tabs.tabs[0], 'a');
  tabs.activate(tabs.tabs[0]);
  await tabs.closeSeveral([tabs.tabs[0], tabs.tabs[1]], { keep: tabs.tabs[2] });
  assert.deepEqual(asked, ['/c']);
});

test('Close All asks first, says how many tabs have unsaved changes, and closes pinned ones too', async () => {
  const {
    context,
    tabs,
    made: [a, b],
  } = opened(['/a', '/b', '/c']);
  const questions = [];
  let answer = false;
  context.gitChangesConfirm = async (question) => {
    questions.push(question);
    return answer;
  };
  tabs.setPinned(a, true);
  b.panel.type('typed');
  await tabs.closeAll();
  assert.equal(tabs.tabs.length, 3);
  assert.equal(questions[0].title, 'Close all 3 tabs?');
  assert.match(questions[0].detail, /^1 tab has unsaved changes\./);

  answer = true;
  b.panel.answer = 'discard';
  assert.equal(await tabs.closeAll(), true);
  assert.equal(tabs.tabs.length, 0);
});

test('Copy Path and Copy Relative Path, from the folder of the project the file is in', () => {
  const copied = [];
  const {
    context,
    tabs,
    made: [inside, nested, outside],
  } = opened(['/w/app/src/a.js', '/w/app/lib/src/b.js', '/tmp/c.js']);
  context.api = { writeClipboard: (text) => copied.push(text) };
  context.cachedProjectTreeAll = { projects: [{ id: 'p', name: 'App', root: '/w/app', folders: [{ path: '/w/app/lib' }] }] };
  entry(tabs, inside, 'Copy Path').onClick();
  entry(tabs, inside, 'Copy Relative Path').onClick();
  entry(tabs, nested, 'Copy Relative Path').onClick();
  assert.deepEqual(copied, ['/w/app/src/a.js', 'src/a.js', 'src/b.js']);
  assert.equal(entry(tabs, outside, 'Copy Relative Path').disabled, true);
  assert.equal(entry(tabs, outside, 'Reveal in Explorer View').disabled, true);
  assert.equal(context.editorRelativePath('C:\\w', 'C:\\w\\src\\a.js'), 'src\\a.js');
  assert.equal(context.editorRelativePath('/w/app', '/w/application/a.js'), null);
});

test('reveal in the system is named after it, and Open in New Window keeps the tab and the unsaved text', async () => {
  for (const [platform, label] of [
    ['darwin', 'Reveal in Finder'],
    ['win32', 'Reveal in File Explorer'],
    ['linux', 'Open Containing Folder'],
  ]) {
    const {
      context,
      tabs,
      made: [a],
    } = opened(['/a']);
    context.api = { platform };
    assert.ok(entry(tabs, a, label), label);
  }
  const {
    context,
    tabs,
    alerts,
    made: [a],
  } = opened(['/a']);
  const calls = [];
  let kept = true;
  context.flushViewerDrafts = () => {
    calls.push('drafts');
    return kept;
  };
  context.api = {
    openFileWindow: async (filePath) => {
      calls.push(filePath);
      return true;
    },
  };
  a.panel.type('typed');
  assert.equal(await entry(tabs, a, 'Open in New Window').onClick(), true);
  assert.deepEqual(calls, ['drafts', '/a']);
  assert.deepEqual(paths(tabs.tabs), ['/a']);
  assert.equal(a.panel.content, 'typed');

  kept = false;
  assert.equal(await tabs.openInWindow(a), false);
  assert.deepEqual(calls, ['drafts', '/a', 'drafts'], 'no window without the draft');
  assert.match(alerts[0], /could not be kept/);
});

test('a right click on a tab opens its menu without showing the tab', () => {
  const {
    context,
    tabs,
    made: [, b],
  } = opened(['/a', '/b']);
  const menus = [];
  context.showContextMenu = (items, position) => menus.push({ items, position });
  tabs.activate(b);
  const click = new context.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 6 });
  tabs.bar.children[0].dispatchEvent(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(tabs.active, b);
  assert.deepEqual({ ...menus[0].position }, { x: 5, y: 6 });
  assert.deepEqual(
    Array.from(menus[0].items)
      .filter((item) => !item.sep)
      .map((item) => item.label),
    ['Close', 'Close Others', 'Close to the Right', 'Close Saved', 'Close All…', 'Copy Path', 'Copy Relative Path', 'Open Containing Folder', 'Reveal in Explorer View', 'Pin', 'Open in New Window'],
  );
});

test("Reveal in Explorer View opens the folders of the project's tree and selects the file", async () => {
  const { context, openIn, editor, pages } = setup({ project: true, files: { '/w/a/src/deep/main.js': 'm', '/w/a/notes.txt': 'n' } });
  await openIn('a', 'src/deep/main.js');
  await openIn('a', 'notes.txt');
  const seen = [];
  Object.assign(context, {
    activeTab: 'projects',
    selectProject: (id, { tab }) => {
      seen.push([id, tab]);
      pages.shown = id;
    },
    CSS: { escape: (value) => value },
  });
  const tabs = editor('a').tabs;
  const reveal = entry(tabs, tabs.find('/w/a/src/deep/main.js'), 'Reveal in Explorer View');
  assert.equal(reveal.disabled, false);
  await reveal.onClick();
  assert.deepEqual(seen, [['a', 'files']]);
  const state = context.filesState(context.findTreeProject('a'), '/w/a');
  assert.deepEqual(Array.from(state.expanded), ['src', 'src/deep']);
  assert.equal(state.selected, 'src/deep/main.js');
  assert.equal(tabs.active.path, '/w/a/src/deep/main.js');
});

// What a redraw of the bar keeps (D4): its tabs are the same elements after render(), so the
// focus stays on the tab it was on. First written from the bar that made new tabs on each render (all false).
test('the bar keeps its tab elements, and the focus, when it is drawn again', () => {
  const { context } = setup();
  const host = context.document.createElement();
  context.document.body.appendChild(host);
  const tabs = new context.EditorTabs(host, { createPanel: (el, _tab, shared) => new context.ViewerPanel(el, shared) });
  const a = tabs.add('/a.js');
  tabs.fill(a, 'a');
  tabs.activate(a);
  const b = tabs.add('/b.js');
  tabs.fill(b, 'b');
  tabs.render();
  const [tabA, tabB] = Array.from(tabs.bar.children);
  tabA.focus();
  tabs.activate(b);
  const after = Array.from(tabs.bar.children);
  assert.deepEqual(
    {
      sameA: after[0] === tabA,
      sameB: after[1] === tabB,
      focusKept: context.document.activeElement === tabA,
      activeMoved: [after[0].classList.contains('active'), after[1].classList.contains('active')],
    },
    { sameA: true, sameB: true, focusKept: true, activeMoved: [false, true] },
  );
});
