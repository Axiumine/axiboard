// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new untitled file in a window of its own (src/main/app/untitled-window.ts):
// the shortcut heard in every page, the Save dialog and the folder it starts
// in, and the question asked before its text is lost.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { UntitledWindows } = require(paths.file('src/main/app/untitled-window.ts'));
const { createFileWindow } = require(paths.file('src/main/app/file-window.ts'));
const { PlaceAsker } = require(paths.file('src/main/app/place-asker.ts'));

const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** A page: it keeps what main sends, and answers where it is when it has a place. */
function makePage(world, folder) {
  const page = Object.assign(new EventEmitter(), {
    sent: [],
    crashed: false,
    isCrashed: () => page.crashed,
    isDestroyed: () => false,
    send(channel, ...args) {
      page.sent.push([channel, ...args]);
      if (channel === 'place-folder-asked' && folder !== undefined) world.call('answer-place-folder', page, args[0], folder);
    },
  });
  return page;
}

function makeWindow(world, page) {
  const win = Object.assign(new EventEmitter(), {
    webContents: page,
    gone: false,
    shown: 0,
    loaded: null,
    isDestroyed: () => win.gone,
    loadFile(file, { query }) {
      win.loaded = [file, query];
    },
    show() {
      win.shown += 1;
    },
    destroy() {
      win.gone = true;
      win.emit('closed');
    },
    /** What the close button does. Returns whether the window stays. */
    close() {
      let stays = false;
      const event = {
        defaultPrevented: false,
        preventDefault() {
          stays = true;
          event.defaultPrevented = true;
        },
      };
      win.emit('close', event);
      if (!stays) win.destroy();
      return stays;
    },
  });
  return win;
}

function setup(t, { places = {}, pick = null, defaultAck = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-untitled-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const projectsRoot = path.join(dir, 'projects');
  fs.mkdirSync(projectsRoot);
  const handlers = new Map();
  const world = { dir, projectsRoot, windows: [], dialogs: [], boxes: [], box: null, pick, call: (channel, page, ...args) => handlers.get(channel)({ sender: page }, ...args) };
  const ipcMain = { handle: (channel, run) => handlers.set(channel, run), on: (channel, run) => handlers.set(channel, run) };
  const createPageWindow = (kind, spec, { offset }) => {
    const win = Object.assign(makeWindow(world, makePage(world)), { kind, spec, offset });
    world.windows.push(win);
    return win;
  };
  const folder = (name) => (name in places ? places[name](dir) : undefined);
  world.main = makeWindow(world, makePage(world, folder('main')));
  world.session = makeWindow(world, makePage(world, folder('session')));
  const files = createFileWindow(
    ipcMain,
    () => {},
    () => ({ openedFiles: { existingFilePath: (file) => file }, createPageWindow, path, appPaths: { page: (name) => name } }),
  );
  world.files = files;
  world.untitled = new UntitledWindows(ipcMain, {
    files,
    mainWindow: () => world.main,
    isPlace: (page) => page === world.session.webContents,
    isFor: (id, { key, metaKey }, page) => id === 'new-untitled-file' && key === 'N' && metaKey && page !== world.recording,
    projectsRoot: () => projectsRoot,
    ...(defaultAck ? {} : { ackMs: 20 }),
    places: new PlaceAsker(ipcMain, Object.keys(places).length ? undefined : 20),
    dialog: {
      showSaveDialog: async (win, options) => {
        world.dialogs.push([win, options]);
        return world.pick ? { canceled: false, filePath: world.pick } : { canceled: true };
      },
      // The box stays open until a test answers it, or its signal goes (as the real one does).
      showMessageBox: (win, options) =>
        new Promise((resolve) => {
          const box = { win, options, answer: (response) => resolve({ response }), open: true };
          world.boxes.push(box);
          world.box = box;
          options.signal.addEventListener('abort', () => {
            box.open = false;
            resolve({ response: options.cancelId });
          });
        }),
    },
  });
  world.press = (page, over = {}) => {
    let taken = false;
    page.emit(
      'before-input-event',
      {
        preventDefault() {
          taken = true;
        },
      },
      { type: 'keyDown', key: 'N', code: 'KeyN', meta: true, shift: true, control: false, alt: false, isAutoRepeat: false, ...over },
    );
    return taken;
  };
  world.untitled.hear(world.main.webContents);
  world.untitled.hear(world.session.webContents);
  /** A new untitled window, opened from `from`. */
  world.open = (from = world.main) => {
    world.press(from.webContents);
    return world.windows.at(-1);
  };
  return world;
}

test('the shortcut opens an empty file, whatever page has the keys', (t) => {
  const world = setup(t);
  assert.equal(world.press(world.main.webContents), true);
  assert.equal(world.press(world.session.webContents), true);
  assert.deepEqual(
    world.windows.map((win) => win.loaded),
    [
      ['file-window.html', { untitled: 'Untitled-1' }],
      ['file-window.html', { untitled: 'Untitled-2' }],
    ],
  );
  assert.deepEqual(
    world.windows.map((win) => [win.kind, win.spec.title, win.offset]),
    [
      ['file', 'Untitled-1', 0],
      ['file', 'Untitled-2', 24],
    ],
  );
  assert.equal(world.files.viewerFileWindows.size, 2);
});

test('the command palette opens one too, from the window it was run in', (t) => {
  const world = setup(t);
  world.call('open-untitled-file', world.session.webContents);
  assert.deepEqual(
    world.windows.map((win) => [win.kind, win.spec.title]),
    [['file', 'Untitled-1']],
  );
});

test('another key, the key let go, and one held down open nothing', (t) => {
  const world = setup(t);
  assert.equal(world.press(world.main.webContents, { key: 'M' }), false);
  assert.equal(world.press(world.main.webContents, { type: 'keyUp' }), false);
  // Held down: still the app's, but it does not open one window after another.
  assert.equal(world.press(world.main.webContents, { isAutoRepeat: true }), true);
  world.recording = world.main.webContents;
  assert.equal(world.press(world.main.webContents), false);
  assert.equal(world.windows.length, 0);
});

test('the number of a closed window is used again', (t) => {
  const world = setup(t);
  const first = world.open();
  world.open();
  assert.equal(first.close(), false);
  assert.equal(world.open().spec.title, 'Untitled-1');
  assert.equal(world.files.viewerFileWindows.size, 2);
});

test('Save asks where, starting in the folder the user is in, and suggests Markdown', async (t) => {
  const world = setup(t, { places: { main: (dir) => dir } });
  const win = world.open();
  assert.deepEqual(await world.call('save-untitled-file', win.webContents, 'hello'), { canceled: true });
  const [[over, options]] = world.dialogs;
  assert.equal(over, win);
  assert.equal(options.defaultPath, path.join(world.dir, 'Untitled-1.md'));
  // Any extension, or none: no filter asks for one.
  assert.equal('filters' in options, false);
  assert.equal(win.gone, false);
});

test("the folder is the one of the window it was opened from, then the main window's, then the projects'", async (t) => {
  const started = async (places, from) => {
    const world = setup(t, { places });
    await world.call('save-untitled-file', world.open(world[from]).webContents, 'x');
    return path.relative(world.dir, path.dirname(world.dialogs[0][1].defaultPath));
  };
  const sub = (name) => (dir) => {
    fs.mkdirSync(path.join(dir, name));
    return path.join(dir, name);
  };
  assert.equal(await started({ main: sub('main'), session: sub('session') }, 'session'), 'session');
  assert.equal(await started({ main: sub('main'), session: () => null }, 'session'), 'main');
  // A folder that is gone, a file, a page that never answers.
  assert.equal(await started({ main: (dir) => path.join(dir, 'gone') }, 'main'), 'projects');
  assert.equal(
    await started(
      {
        main: (dir) => {
          fs.writeFileSync(path.join(dir, 'file'), '');
          return path.join(dir, 'file');
        },
      },
      'main',
    ),
    'projects',
  );
  assert.equal(await started({}, 'main'), 'projects');
});

test("with no main window and no projects' folder yet, the home folder", async (t) => {
  const world = setup(t);
  const win = world.open();
  world.main.gone = true;
  fs.rmdirSync(world.projectsRoot);
  await world.call('save-untitled-file', win.webContents, 'x');
  assert.equal(path.dirname(world.dialogs[0][1].defaultPath), os.homedir());
});

test("saved, the window is the file's: it closes without a question and the file comes forward when opened again", async (t) => {
  const world = setup(t);
  const win = world.open();
  world.pick = path.join(world.dir, 'Makefile');
  world.call('set-untitled-dirty', win.webContents, true);
  assert.deepEqual(await world.call('save-untitled-file', win.webContents, 'all:\n'), { ok: true, filePath: world.pick });
  assert.equal(fs.readFileSync(world.pick, 'utf8'), 'all:\n');
  assert.equal(world.untitled.anyUnsaved(), false);
  win.isMinimized = () => false;
  win.focus = () => {};
  world.files.openFileWindow(world.pick, { reuse: true });
  assert.equal(world.windows.length, 1);
  assert.equal(win.close(), false);
  assert.equal(world.files.viewerFileWindows.size, 0);
  // Its number is free again.
  assert.equal(world.open().spec.title, 'Untitled-1');
});

test('a file that cannot be written says why, and the text is still unsaved', async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  world.pick = path.join(world.dir, 'gone', 'notes.md');
  const saved = await world.call('save-untitled-file', win.webContents, 'x');
  assert.equal(saved.ok, false);
  assert.match(saved.error, /ENOENT/);
  assert.equal(world.untitled.anyUnsaved(), true);
});

test('a page that is no untitled window saves nothing', async (t) => {
  const world = setup(t);
  world.pick = path.join(world.dir, 'notes.md');
  assert.equal((await world.call('save-untitled-file', world.main.webContents, 'x')).ok, false);
  world.call('set-untitled-dirty', world.main.webContents, true);
  world.call('answer-untitled-close', world.main.webContents, true);
  world.call('answer-place-folder', world.main.webContents, 99, '/');
  assert.equal(world.dialogs.length, 0);
  assert.equal(world.untitled.anyUnsaved(), false);
});

test('closed with text, the window asks its page first: it goes or stays as answered', async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  const asked = () => win.webContents.sent.filter(([channel]) => channel === 'untitled-close-asked').length;
  assert.equal(win.close(), true);
  assert.equal(win.close(), true);
  assert.equal(asked(), 1, 'one question at a time');
  world.call('answer-untitled-close', win.webContents, false);
  await soon();
  assert.equal(win.gone, false);
  assert.equal(win.close(), true);
  assert.equal(asked(), 2);
  world.call('answer-untitled-close', win.webContents, true);
  await soon();
  assert.equal(win.gone, true);
  assert.equal(world.untitled.anyUnsaved(), false);
});

test('a window emptied again, or whose page crashed, just closes', async (t) => {
  const world = setup(t);
  const emptied = world.open();
  world.call('set-untitled-dirty', emptied.webContents, true);
  world.call('set-untitled-dirty', emptied.webContents, false);
  assert.equal(emptied.close(), false);
  const crashed = world.open();
  world.call('set-untitled-dirty', crashed.webContents, true);
  crashed.webContents.crashed = true;
  crashed.close();
  await soon();
  assert.equal(crashed.gone, true);
});

test('before the app goes, every unsaved window is asked in turn; one that stays stops the rest', async (t) => {
  const world = setup(t);
  const [a, b, empty] = [world.open(), world.open(), world.open()];
  for (const win of [a, b]) world.call('set-untitled-dirty', win.webContents, true);
  const askedOf = (win) => win.webContents.sent.some(([channel]) => channel === 'untitled-close-asked');

  let settled = world.untitled.settle();
  await soon();
  assert.deepEqual([askedOf(a), askedOf(b), a.shown], [true, false, 1]);
  world.call('answer-untitled-close', a.webContents, false);
  assert.equal(await settled, false);
  assert.deepEqual([a.gone, askedOf(b)], [false, false]);

  settled = world.untitled.settle();
  await soon();
  world.call('answer-untitled-close', a.webContents, true);
  await soon();
  world.call('answer-untitled-close', b.webContents, true);
  assert.equal(await settled, true);
  assert.deepEqual([a.gone, b.gone, empty.gone], [true, true, false]);
  assert.equal(await world.untitled.settle(), true);
});

test('a window gone while it is asked does not hold the app', async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  const settled = world.untitled.settle();
  await soon();
  win.destroy();
  assert.equal(await settled, true);
});

test('saved from the question, the window closes', async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  world.pick = path.join(world.dir, 'notes.md');
  win.close();
  await world.call('save-untitled-file', win.webContents, 'x');
  world.call('answer-untitled-close', win.webContents, true);
  await soon();
  assert.equal(win.gone, true);
});

const later = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

test('a page that says it got the question is waited for as long as the user takes', async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  assert.equal(win.close(), true);
  world.call('ack-untitled-close', win.webContents);
  await later(120);
  assert.equal(world.boxes.length, 0, 'no box: the page is asking the user');
  assert.equal(win.gone, false);
  world.call('answer-untitled-close', win.webContents, true);
  await soon();
  assert.equal(win.gone, true);
});

test('a page that does not say it got the question: the user is asked, and Close Anyway closes the window', async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  const settled = world.untitled.settle();
  await later(60);
  assert.equal(world.boxes.length, 1);
  const { options } = world.box;
  assert.equal(world.box.win, win);
  assert.equal(options.message, 'Untitled-1 is not answering');
  assert.deepEqual(options.buttons, ['Wait', 'Close Anyway']);
  assert.match(options.detail, /text is lost/);
  world.box.answer(1);
  assert.equal(await settled, true);
  assert.equal(win.gone, true);
});

test("Wait keeps waiting, the question comes back after a while, and the page's own word ends it", async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  win.close();
  await later(60);
  world.box.answer(0);
  await later(80);
  assert.equal(world.boxes.length, 1, 'not at once');
  assert.equal(win.gone, false);
  await later(200);
  assert.equal(world.boxes.length, 2, 'asked again');
  world.call('ack-untitled-close', win.webContents);
  await soon();
  assert.equal(world.box.open, false, 'the box goes when the page answers');
  await later(250);
  assert.equal(world.boxes.length, 2);
  world.call('answer-untitled-close', win.webContents, false);
  await soon();
  assert.equal(win.gone, false);
});

test('a window that closes while the user is asked takes the question with it', async (t) => {
  const world = setup(t);
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  const settled = world.untitled.settle();
  await later(60);
  win.destroy();
  assert.equal(await settled, true);
  assert.equal(world.box.open, false);
  const other = world.open();
  world.call('set-untitled-dirty', other.webContents, true);
  other.close();
  other.gone = true;
  await later(60);
  assert.equal(world.boxes.length, 1, 'a window that is gone is not asked about');
  world.call('answer-untitled-close', other.webContents, false);
  await soon();
});

test('a page has three seconds to say it got the question', async (t) => {
  const world = setup(t, { defaultAck: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const win = world.open();
  world.call('set-untitled-dirty', win.webContents, true);
  win.close();
  t.mock.timers.tick(2999);
  await soon();
  assert.equal(world.boxes.length, 0);
  t.mock.timers.tick(1);
  await soon();
  assert.equal(world.boxes.length, 1);
  world.call('ack-untitled-close', win.webContents);
  await soon();
  assert.equal(world.box.open, false);
});
