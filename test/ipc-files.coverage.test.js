// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/files.ts: what each file handler asks its dependencies and what it answers, on each platform.
const srcPaths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const nodePath = require('node:path');
const nodeFs = require('node:fs');
const nodeOs = require('node:os');
const files = require(srcPaths.file('ipc/files'));

const realPlatform = process.platform;
const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });
afterEach(() => setPlatform(realPlatform));

function filesWorld(over = {}) {
  const calls = [];
  const ipc = fakeIpc();
  const messages = [];
  const opens = [];
  const log =
    (name, result) =>
    (...args) => {
      calls.push([name, args]);
      return typeof result === 'function' ? result(...args) : result;
    };
  const deps = {
    resolvePendingDiff: log('resolvePendingDiff', 'diff'),
    resolveTerminalFiles: log('resolveTerminalFiles', 'terminal files'),
    resolveDocumentLink: log('resolveDocumentLink', 'link'),
    openFileExternally: async (...args) => {
      calls.push(['openFileExternally', args.slice(0, 2)]);
      return { opened: true };
    },
    shell: { tag: 'shell' },
    log: {
      warn: (...args) => {
        calls.push(['warn', args]);
      },
    },
    BrowserWindow: { fromWebContents: () => ({ id: 'sender-window', isDestroyed: () => false, popup: 1 }) },
    ShareMenu: class {
      constructor(options) {
        this.options = options;
      }
      popup(options) {
        calls.push(['popup', this.options, options.window.id]);
      }
    },
    shareFile: (filePath, options) => {
      calls.push(['shareFile', filePath]);
      options.share('/shared/a.txt');
      return { shared: true };
    },
    readPreviewFile: log('readPreviewFile', { text: 'preview' }),
    stagedVersion: async (filePath) => `staged ${filePath}`,
    listProjectDirectory: log('listProjectDirectory', ['a', 'b']),
    manageProjectEntry: async (...args) => {
      const [projectPath, relativePath, { action, newName }, options] = args;
      calls.push(['manageProjectEntry', [projectPath, relativePath, action, newName]]);
      calls.push(['confirmed', await options.confirmTrash('/p/dir/file.txt', false)]);
      calls.push(['confirmedDirectory', await options.confirmTrash('/p/dir', true)]);
      return { done: action };
    },
    dialog: {
      showMessageBox: async (win, options) => {
        messages.push([win, options]);
        return { response: over.response ?? 1 };
      },
      showOpenDialog: async (win, options) => {
        opens.push([win, options]);
        return over.picked ?? { canceled: false, filePaths: ['/Applications/Editor.app'] };
      },
    },
    mainWindow: { id: 'main-window' },
    path: nodePath,
    drafts: { follow: (result) => calls.push(['follow', result]) },
    trashProjectEntries: async (projectPath, relativePaths, options) => {
      calls.push(['trashProjectEntries', [projectPath, relativePaths]]);
      calls.push(['trashConfirmed', await options.confirm(['x'])]);
      return { trashed: relativePaths };
    },
    FileSelection: { trashQuestion: (entries, options) => ({ title: `Trash ${entries.length} on ${options.platform}`, detail: 'detail', confirm: 'Move them' }) },
    createProjectEntry: log('createProjectEntry', { created: true }),
    // Both copy on the file system's own threads, and answer later.
    duplicateProjectEntry: async (...args) => log('duplicateProjectEntry', { duplicated: true })(...args),
    pasteProjectEntry: async (...args) => log('pasteProjectEntry', { pasted: true })(...args),
    fileTimeline: {
      getFileTimeline: log('getFileTimeline', { timeline: [] }),
      getFileTimelineDiff: log('getFileTimelineDiff', { diff: '' }),
      getFileAtCommit: log('getFileAtCommit', { content: '' }),
    },
    resolveProjectEntry: (root, relativePath) => (relativePath === undefined ? { root: '/proj', resolved: '/proj' } : { root, resolved: nodePath.join(root, relativePath) }),
    fs: {
      realpathSync: (file) => file,
      statSync: () => ({ isFile: () => over.isFile ?? true }),
      existsSync: (file) => (over.exists ?? (() => true))(file),
      readFileSync: () => Buffer.from('was'),
      writeFileSync: (...args) => calls.push(['write', args]),
    },
    execFile: (file, args, callback) => {
      calls.push(['execFile', file, args]);
      over.execFile ? over.execFile(callback) : callback(null, '', '');
    },
    projectSearch: { search: log('search', 'found'), replace: log('replace', 'replaced') },
    readProjectFile: log('readProjectFile', { text: 'file' }),
    ...over.deps,
  };
  files.register(ipc.ipcMain, () => deps);
  return { ipc, calls, messages, opens };
}

const projectFiles = require(srcPaths.file('project-files'));

test('the simple handlers pass the page request on and answer what they get', async () => {
  const { ipc, calls } = filesWorld();
  assert.equal(await ipc.invoke('mcp-diff-response', 's1', 'd1', 'accept', 'text'), 'diff');
  assert.equal(await ipc.invoke('resolve-terminal-files', ['a'], { cwd: '/' }), 'terminal files');
  assert.equal(await ipc.invoke('resolve-document-link', './b.md', '/a.md'), 'link');
  assert.deepEqual(calls, [
    ['resolvePendingDiff', ['s1', 'd1', 'accept', 'text']],
    ['resolveTerminalFiles', [['a'], { cwd: '/' }]],
    ['resolveDocumentLink', ['./b.md', '/a.md']],
  ]);
});

test('the file editor marks changes against the staged copy', async () => {
  const { ipc } = filesWorld();
  assert.deepEqual(await ipc.invoke('get-file-change-base', '/f'), { base: 'staged /f' });
});

test('a file opens in its app, and a failure is answered as an error', async () => {
  const { ipc, calls } = filesWorld();
  assert.deepEqual(await ipc.invoke('open-file-externally', '/f', '/root'), { ok: true, opened: true });
  assert.deepEqual(calls, [['openFileExternally', ['/f', '/root']]]);
  const failing = filesWorld({
    deps: {
      openFileExternally: async () => {
        throw new Error('no app');
      },
    },
  });
  assert.deepEqual(await failing.ipc.invoke('open-file-externally', '/f', '/root'), { ok: false, error: 'no app' });
  assert.deepEqual(failing.calls, [['warn', ['[open-file-externally] could not open', '/f', 'no app']]]);
  const slow = filesWorld({ deps: { openFileExternally: async () => ({ filePath: '/f', unconfirmed: true }) } });
  assert.deepEqual(await slow.ipc.invoke('open-file-externally', '/f', '/root'), { ok: true, filePath: '/f', unconfirmed: true });
  assert.deepEqual(slow.calls, [['warn', ['[open-file-externally] the system did not say whether it opened the file in time:', '/f']]]);
});

test('sharing needs macOS: elsewhere it answers that, on macOS the share menu pops up over the window', async () => {
  const other = filesWorld();
  setPlatform('linux');
  assert.deepEqual(await other.ipc.handlers.get('share-file')({ sender: {} }, '/a.txt'), { ok: false, error: 'Sharing files is only available on macOS' });
  setPlatform('darwin');
  const mac = filesWorld();
  assert.deepEqual(await mac.ipc.handlers.get('share-file')({ sender: {} }, '/a.txt'), { ok: true, shared: true });
  assert.deepEqual(mac.calls, [
    ['shareFile', '/a.txt'],
    ['popup', { filePaths: ['/shared/a.txt'] }, 'sender-window'],
  ]);
  const failing = filesWorld({
    deps: {
      shareFile: () => {
        throw new Error('no menu');
      },
    },
  });
  assert.deepEqual(await failing.ipc.handlers.get('share-file')({ sender: {} }, '/a.txt'), { ok: false, error: 'no menu' });
});

test('a file read for a panel answers the text, or the error with its code', async () => {
  const { ipc, calls } = filesWorld();
  assert.deepEqual(await ipc.invoke('read-file-for-panel', '/f'), { ok: true, text: 'preview' });
  assert.deepEqual(calls, [['readPreviewFile', ['/f', undefined, { withVersion: true }]]], 'with the version a save sends back');
  const failing = filesWorld({
    deps: {
      readPreviewFile: () => {
        throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      },
    },
  });
  assert.deepEqual(await failing.ipc.invoke('read-file-for-panel', '/f'), { ok: false, error: 'gone', code: 'ENOENT' });
  const project = filesWorld({
    deps: {
      readProjectFile: () => {
        throw Object.assign(new Error('big'), { code: 'E2BIG' });
      },
    },
  });
  assert.deepEqual(await project.ipc.invoke('read-project-file', '/p', 'a'), { ok: false, error: 'big', code: 'E2BIG' });
  const read = filesWorld();
  assert.deepEqual(await read.ipc.invoke('read-project-file', '/p', 'a'), { ok: true, text: 'file' });
  assert.deepEqual(read.calls, [['readProjectFile', ['/p', 'a', { withVersion: true }]]], 'with the version that the editor of the file sends back with a save');
});

test('a project folder is listed, and a failure is answered as an error', async () => {
  const { ipc, calls } = filesWorld();
  assert.deepEqual(await ipc.invoke('list-project-directory', '/p', 'src'), { ok: true, entries: ['a', 'b'] });
  assert.deepEqual(calls, [['listProjectDirectory', ['/p', 'src']]]);
  const failing = filesWorld({
    deps: {
      listProjectDirectory: () => {
        throw new Error('outside');
      },
    },
  });
  assert.deepEqual(await failing.ipc.invoke('list-project-directory', '/p', '..'), { ok: false, error: 'outside' });
  const rejecting = filesWorld({
    deps: {
      listProjectDirectory: async () => {
        throw new Error('gone');
      },
    },
  });
  assert.deepEqual(await rejecting.ipc.invoke('list-project-directory', '/p', 'x'), { ok: false, error: 'gone' });
  const slow = filesWorld({ deps: { listProjectDirectory: async () => ['late'] } });
  assert.deepEqual(await slow.ipc.invoke('list-project-directory', '/p', 'x'), { ok: true, entries: ['late'] });
});

test('an entry is trashed only after the question, worded for the Trash on Linux and the Recycle Bin on Windows', async () => {
  const linux = filesWorld({ response: 1 });
  assert.deepEqual(await linux.ipc.invoke('manage-project-entry', '/p', 'f.txt', 'trash', null), { ok: true, done: 'trash' });
  assert.equal(linux.messages[0][0].id, 'main-window');
  assert.equal(linux.messages[0][1].message, 'Move "file.txt" to the Trash?');
  assert.match(linux.messages[0][1].detail, /^The file can be restored from the Trash\./);
  assert.match(linux.messages[1][1].detail, /^The folder and its contents can be restored/);
  assert.deepEqual(
    linux.calls.filter((c) => c[0].startsWith('confirmed')),
    [
      ['confirmed', true],
      ['confirmedDirectory', true],
    ],
  );
  assert.deepEqual(linux.calls.at(-1), ['follow', { done: 'trash' }]);
  setPlatform('win32');
  const windows = filesWorld({ response: 0 });
  await windows.ipc.invoke('manage-project-entry', '/p', 'f.txt', 'trash', null);
  assert.equal(windows.messages[0][1].message, 'Move "file.txt" to the Recycle Bin?');
  assert.deepEqual(windows.messages[0][1].buttons, ['Cancel', 'Move to Recycle Bin']);
  assert.deepEqual(
    windows.calls.filter((c) => c[0].startsWith('confirmed')),
    [
      ['confirmed', false],
      ['confirmedDirectory', false],
    ],
  );
});

test('a failed entry action is answered as an error', async () => {
  const { ipc } = filesWorld({
    deps: {
      manageProjectEntry: async () => {
        throw new Error('exists');
      },
    },
  });
  assert.deepEqual(await ipc.invoke('manage-project-entry', '/p', 'f', 'rename', 'g'), { ok: false, error: 'exists' });
});

test('ticked entries go to the Trash after one question over the window that asked', async () => {
  const { ipc, calls, messages } = filesWorld();
  assert.deepEqual(await ipc.handlers.get('trash-project-entries')({ sender: {} }, '/p', ['a', 'b']), { ok: true, trashed: ['a', 'b'] });
  assert.equal(messages[0][0].id, 'sender-window');
  assert.equal(messages[0][1].message, `Trash 1 on ${process.platform}`);
  assert.deepEqual(messages[0][1].buttons, ['Cancel', 'Move them']);
  assert.deepEqual(
    calls.filter((c) => c[0] === 'trashConfirmed'),
    [['trashConfirmed', true]],
  );
  assert.deepEqual(calls.at(-1), ['follow', { trashed: ['a', 'b'] }]);
});

test('without a live window of the sender the question is over the main window; failures are answered', async () => {
  const noSender = filesWorld();
  await noSender.ipc.handlers.get('trash-project-entries')(null, '/p', ['a']);
  assert.equal(noSender.messages[0][0].id, 'main-window');
  const destroyed = filesWorld({ deps: { BrowserWindow: { fromWebContents: () => ({ id: 'dead', isDestroyed: () => true }) } } });
  await destroyed.ipc.handlers.get('trash-project-entries')({ sender: {} }, '/p', ['a']);
  assert.equal(destroyed.messages[0][0].id, 'main-window');
  const failing = filesWorld({
    deps: {
      trashProjectEntries: async () => {
        throw new Error('busy');
      },
    },
  });
  assert.deepEqual(await failing.ipc.handlers.get('trash-project-entries')({ sender: {} }, '/p', ['a']), { ok: false, error: 'busy' });
  const cancelled = filesWorld({ response: 0 });
  await cancelled.ipc.handlers.get('trash-project-entries')({ sender: {} }, '/p', ['a']);
  assert.deepEqual(
    cancelled.calls.filter((c) => c[0] === 'trashConfirmed'),
    [['trashConfirmed', false]],
  );
});

test('the explorer actions answer the result spread into ok, or the error', async () => {
  const { ipc, calls } = filesWorld();
  assert.deepEqual(await ipc.invoke('create-project-entry', '/p', 'dir', 'a.txt', 'file'), { ok: true, created: true });
  assert.deepEqual(await ipc.invoke('duplicate-project-entry', '/p', 'a.txt'), { ok: true, duplicated: true });
  assert.deepEqual(await ipc.invoke('paste-project-entry', '/s', 'a', '/t', 'dir', 'copy'), { ok: true, pasted: true });
  assert.deepEqual(await ipc.invoke('get-file-timeline', '/p', 'a'), { ok: true, timeline: [] });
  assert.deepEqual(await ipc.invoke('get-file-timeline-diff', '/p', 'a', 'h', '/r', 'old'), { ok: true, diff: '' });
  assert.deepEqual(await ipc.invoke('get-file-at-commit', '/p', 'a', 'h', '/r'), { ok: true, content: '' });
  assert.deepEqual(calls, [
    ['createProjectEntry', ['/p', 'dir', 'a.txt', 'file']],
    ['duplicateProjectEntry', ['/p', 'a.txt']],
    ['pasteProjectEntry', [{ projectPath: '/s', relativePath: 'a' }, { projectPath: '/t', folderRelative: 'dir' }, 'copy']],
    ['follow', { pasted: true }],
    ['getFileTimeline', ['/p', 'a']],
    ['getFileTimelineDiff', ['/p', 'a', 'h', { repoPath: '/r', oldPath: 'old' }]],
    ['getFileAtCommit', ['/p', 'a', 'h', '/r']],
  ]);
  const failing = filesWorld({
    deps: {
      createProjectEntry: () => {
        throw new Error('exists');
      },
    },
  });
  assert.deepEqual(await failing.ipc.invoke('create-project-entry', '/p', '', 'a', 'file'), { ok: false, error: 'exists' });
  const refused = filesWorld({
    deps: {
      pasteProjectEntry: async () => {
        throw new Error('"a" already exists in that folder');
      },
    },
  });
  assert.deepEqual(await refused.ipc.invoke('paste-project-entry', '/s', 'a', '/t', '', 'move'), { ok: false, error: '"a" already exists in that folder' });
  assert.deepEqual(refused.calls, [], 'a paste that failed is followed by no editor');
  assert.deepEqual(await refused.ipc.invoke('duplicate-project-entry', '/p', 'a'), { ok: true, duplicated: true });
});

test('Go to File asks for the names of the files of the folders', async () => {
  const { ipc } = filesWorld();
  const [{ folder, files }] = await ipc.invoke('list-project-file-names', [__dirname]);
  assert.equal(folder, __dirname);
  assert.ok(files.includes('ipc-files.coverage.test.js'));
});

test('search and replace take the folder as a string and the options or {}', async () => {
  const { ipc, calls } = filesWorld();
  assert.equal(await ipc.invoke('search-project-files', '/p', { q: 'x' }), 'found');
  assert.equal(await ipc.invoke('search-project-files'), 'found');
  assert.equal(await ipc.invoke('replace-in-project-files', '/p', { q: 'x' }), 'replaced');
  assert.equal(await ipc.invoke('replace-in-project-files'), 'replaced');
  assert.deepEqual(calls, [
    ['search', ['/p', { q: 'x' }]],
    ['search', ['', {}]],
    ['replace', ['/p', { q: 'x' }]],
    ['replace', ['', {}]],
  ]);
});

test('saving a panel file writes an existing file; a missing one only with create and a folder that is still there', async () => {
  const exists = (file) => file === '/dir' || file === '/dir/here.txt';
  const { ipc, calls } = filesWorld({ exists });
  assert.deepEqual(await ipc.invoke('save-file-for-panel', '/dir/here.txt', 'text', null), { ok: true });
  assert.deepEqual(await ipc.invoke('save-file-for-panel', '/dir/gone.txt', 'text', { create: true }), { ok: true, version: projectFiles.sha1Hex(Buffer.from('text')) });
  assert.deepEqual(await ipc.invoke('save-file-for-panel', '/dir/gone.txt', 'text', { create: false }), { ok: false, error: 'File does not exist' });
  assert.deepEqual(await ipc.invoke('save-file-for-panel', '/other/gone.txt', 'text', { create: true }), { ok: false, error: 'File does not exist' });
  assert.deepEqual(await ipc.invoke('save-file-for-panel', '/dir/gone.txt', 'text', undefined), { ok: false, error: 'File does not exist' });
  assert.deepEqual(calls, [
    ['write', ['/dir/here.txt', 'text', 'utf8']],
    ['write', ['/dir/gone.txt', 'text', { encoding: 'utf8', flag: 'wx' }]],
  ]);
  const failing = filesWorld({
    deps: {
      fs: {
        existsSync: () => true,
        readFileSync: () => Buffer.from('was'),
        writeFileSync: () => {
          throw new Error('read-only');
        },
      },
    },
  });
  assert.deepEqual(await failing.ipc.invoke('save-file-for-panel', '/f', 'x', null), { ok: false, error: 'read-only' });
});

/** The version of what is in a file, as a panel read gets it. */
const versionIn = (file) => projectFiles.readPreviewFile(file, nodePath.dirname(file), { withVersion: true }).version;

test('a panel save that carries the version it read writes only over that file, and says CHANGED over another', async () => {
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'panel-save-'));
  try {
    const file = nodePath.join(dir, 'a.txt');
    nodeFs.writeFileSync(file, 'read');
    const { ipc } = filesWorld({ deps: { fs: nodeFs } });
    const read = versionIn(file);
    const saved = await ipc.invoke('save-file-for-panel', file, 'mine', { expectedVersion: read });
    assert.equal(nodeFs.readFileSync(file, 'utf8'), 'mine');
    assert.deepEqual(saved, { ok: true, version: versionIn(file) }, 'the answer is the version of what was written');
    nodeFs.writeFileSync(file, 'newer');
    assert.deepEqual(await ipc.invoke('save-file-for-panel', file, 'again', { expectedVersion: saved.version }), {
      ok: false,
      code: 'CHANGED',
      error: 'The file changed on the computer',
      version: versionIn(file),
    });
    assert.equal(nodeFs.readFileSync(file, 'utf8'), 'newer', 'nothing was written');
    assert.equal((await ipc.invoke('save-file-for-panel', file, 'again', { expectedVersion: versionIn(file) })).ok, true);
    assert.deepEqual(await ipc.invoke('save-file-for-panel', file, 'plain', null), { ok: true }, 'a panel that sends no version writes what it has');
    assert.equal(nodeFs.readFileSync(file, 'utf8'), 'plain');
  } finally {
    nodeFs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a versioned panel save writes through a symbolic link, leaving the link; a file that is gone is created without a version', async () => {
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'panel-save-'));
  try {
    const real = nodePath.join(dir, 'real.txt');
    const link = nodePath.join(dir, 'link.txt');
    nodeFs.writeFileSync(real, 'read');
    nodeFs.symlinkSync(real, link);
    const { ipc } = filesWorld({ deps: { fs: nodeFs } });
    assert.equal((await ipc.invoke('save-file-for-panel', link, 'mine', { expectedVersion: versionIn(real) })).ok, true);
    assert.equal(nodeFs.lstatSync(link).isSymbolicLink(), true);
    assert.equal(nodeFs.readFileSync(real, 'utf8'), 'mine');
    const gone = nodePath.join(dir, 'gone.txt');
    assert.deepEqual(await ipc.invoke('save-file-for-panel', gone, 'back', { create: true, expectedVersion: 'x' }), { ok: true, version: versionIn(gone) });
    assert.equal(nodeFs.readFileSync(gone, 'utf8'), 'back');
    assert.deepEqual(
      await ipc.invoke('save-file-for-panel', gone, 'mine', { create: true }),
      {
        ok: false,
        code: 'CHANGED',
        error: 'The file changed on the computer',
        version: versionIn(gone),
      },
      'a file that came back is not written over',
    );
    assert.equal(nodeFs.readFileSync(gone, 'utf8'), 'back');
    assert.deepEqual(await ipc.invoke('save-file-for-panel', nodePath.join(dir, 'none.txt'), 'x', { expectedVersion: 'x' }), { ok: false, error: 'File does not exist' });
  } finally {
    nodeFs.rmSync(dir, { recursive: true, force: true });
  }
});

function openWith(over, ...args) {
  setPlatform('darwin');
  const world = filesWorld(over);
  return world.ipc.invoke('open-file-with-app', ...args).then((answer) => ({ answer, ...world }));
}

test('Open With is for macOS only, an absolute file path, and an existing file', async () => {
  setPlatform('linux');
  assert.deepEqual(await filesWorld().ipc.invoke('open-file-with-app', '/proj/a.txt', '/proj'), { ok: false, error: 'Open With is only available on macOS' });
  assert.deepEqual((await openWith({}, 'a.txt', '/proj')).answer, { ok: false, error: 'File path must be absolute' });
  assert.deepEqual((await openWith({}, 42, '/proj')).answer, { ok: false, error: 'File path must be absolute' });
  assert.deepEqual((await openWith({ isFile: false }, '/proj/a', '/proj')).answer, { ok: false, error: 'Not a file' });
});

test('Open With a recent pick opens the file in that .app', async () => {
  const { answer, calls } = await openWith({}, '/proj/a.txt', '/proj', '/Applications/Editor.app');
  assert.deepEqual(answer, { ok: true, appPath: '/Applications/Editor.app', appName: 'Editor' });
  assert.deepEqual(
    calls.filter((c) => c[0] === 'execFile'),
    [['execFile', 'open', ['-a', '/Applications/Editor.app', '/proj/a.txt']]],
  );
});

test('Open With without a pick asks the dialog; a cancelled dialog changes nothing', async () => {
  const picked = await openWith({}, '/proj/a.txt', '/proj');
  assert.equal(picked.answer.appName, 'Editor');
  assert.equal(picked.opens[0][1].title, 'Open a.txt with');
  assert.equal(picked.opens[0][0].id, 'main-window');
  const cancelled = await openWith({ picked: { canceled: true, filePaths: [] } }, '/proj/a.txt', '/proj');
  assert.deepEqual(cancelled.answer, { ok: true, cancelled: true });
  const empty = await openWith({ picked: { canceled: false, filePaths: [] } }, '/proj/a.txt', '/proj');
  assert.deepEqual(empty.answer, { ok: true, cancelled: true });
});

test('Open With refuses what is not an existing application', async () => {
  for (const app of [42, 'relative.app', '/Applications/tool', '/Applications/Gone.app']) {
    const { answer } = await openWith({ exists: (file) => file !== '/Applications/Gone.app' }, '/proj/a.txt', '/proj', app);
    assert.deepEqual(answer, { ok: false, error: 'Not an application' });
  }
});

test('Open With answers the message of the open command when it fails', async () => {
  const stderr = await openWith({ execFile: (callback) => callback(new Error('exit 1'), '', ' app crashed \n') }, '/proj/a.txt', '/proj', '/Applications/Editor.app');
  assert.deepEqual(stderr.answer, { ok: false, error: 'app crashed' });
  const bare = await openWith({ execFile: (callback) => callback(new Error('exit 1'), '', '') }, '/proj/a.txt', '/proj', '/Applications/Editor.app');
  assert.deepEqual(bare.answer, { ok: false, error: 'exit 1' });
});
