// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text an editor sends over a file with more than one kind of line end: a line the user did not touch keeps its own,
// a lone carriage return too, and a change of every line end the user chose is made.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { haveGit, makeRepo, rmrf } = require('./helpers/git-actions-rig');

const { keepLineEnds, savingChosen, savingFor } = require(srcPaths.file('text-line-ends'));
const { saveText } = require(srcPaths.file('versioned-save'));
const { savePanelFile } = require(srcPaths.file('panel-save'));
const { writeBrief } = require(srcPaths.file('brief-save'));
const { registerMemories } = require(srcPaths.file('ipc/app-memories'));
const { registerPlans } = require(srcPaths.file('ipc/app-plans'));
const { sha1Hex } = require(srcPaths.file('project-files'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const git = require(srcPaths.file('git'));

/** A text as an editor gives it back: every line break as `end`. */
const asEditor = (text, end) => text.replaceAll(/\r\n|\r|\n/g, end);

const MIXED = 'one\ntwo\r\nlone\rcr\nlast';
const WRITTEN = 'one\ntwo\r\nlone\rcr\nlast Z';

test('a file of one kind of line end, or of none, gets the text as the editor sends it', () => {
  for (const disk of ['a\r\nb\r\n', 'a\nb\n', 'a\rb', 'a', '']) {
    assert.equal(keepLineEnds(disk, 'a\nb\nc\n'), 'a\nb\nc\n');
    assert.equal(keepLineEnds(disk, 'a\r\nb'), 'a\r\nb');
  }
});

test('a phone keeps the line ends of a file with one kind of them, which its editor cannot have', () => {
  const onPhone = (disk, edited) => savingFor('phone', () => keepLineEnds(disk, edited));
  const lines = (end, ...texts) => texts.map((text) => `${text}${end}`).join('');
  for (const end of ['\r\n', '\r', '\n']) {
    const disk = lines(end, 'a', 'b', 'c');
    assert.equal(onPhone(disk, 'a\nb\nc\n'), disk, 'nothing touched');
    assert.equal(onPhone(disk, 'a\nB\nc\n'), lines(end, 'a', 'B', 'c'), 'one line changed');
    assert.equal(onPhone(disk, 'a\nb\nc\nd\ne\n'), lines(end, 'a', 'b', 'c', 'd', 'e'), 'lines added at the end');
    assert.equal(onPhone(disk, 'a\nb\nc'), lines(end, 'a', 'b').concat('c'), 'the last line end taken away');
    assert.equal(onPhone(disk, ''), '');
  }
  assert.equal(onPhone('', 'a\nb\n'), 'a\nb\n');
  assert.equal(onPhone('one line', 'one line\ntwo'), 'one line\ntwo');
  assert.equal(onPhone('\uFEFFa\r\nb\r\n', '\uFEFFa\nB\n'), '\uFEFFa\r\nB\r\n');
  // Who can have the other kinds still sends what is written.
  for (const who of ['terminal', 'voice'])
    assert.equal(
      savingFor(who, () => keepLineEnds('a\r\nb\r\n', 'a\nb\n')),
      'a\nb\n',
    );
});

test('each line that was not touched keeps its line end, a lone carriage return too', () => {
  assert.equal(keepLineEnds(MIXED, `${asEditor(MIXED, '\n')} Z`), WRITTEN);
  assert.equal(keepLineEnds(MIXED, asEditor(MIXED, '\n')), MIXED);
  // The desktop's editors send CRLF for a file that has it in most of its lines.
  const mostly = 'a\r\nb\r\nlone\rcr\r\nc\n';
  assert.equal(keepLineEnds(mostly, asEditor(mostly, '\r\n')), mostly);
  // A phone sends LF whatever the file has.
  assert.equal(keepLineEnds('a\r\nb\r\nc\n', 'a\nB\nc\n'), 'a\r\nB\r\nc\n');
  assert.equal(keepLineEnds(MIXED, ''), '');
  // With no CRLF at all, LF is the kind of the file.
  assert.equal(keepLineEnds('a\rb\nc', 'a\nB\nc'), 'a\rB\nc');
});

test('a new line gets the end of the line it stands for, or of the one before it', () => {
  // At the start, the line after it says; after a line, that one.
  assert.equal(keepLineEnds('a\nb\r\n', 'z\na\nx\nb\ny\n'), 'z\na\nx\nb\r\ny\r\n');
  // Lines replaced one for one, more by one: the last of those replaced says for the rest.
  assert.equal(keepLineEnds('h\na\r\nb\nt\n', 'h\nA\nB\nC\nt\n'), 'h\nA\r\nB\nC\nt\n');
  assert.equal(keepLineEnds('h\na\r\nb\nt\n', 'h\nQ\nt\n'), 'h\nQ\r\nt\n');
  // A line gone.
  assert.equal(keepLineEnds('a\r\nb\nc\rd\n', 'a\nc\nd\n'), 'a\r\nc\rd\n');
});

test('the end of the file is as the editor has it', () => {
  // Lines added after a last line with no end, which gets that of the line before it.
  assert.equal(keepLineEnds('a\r\nb\nlast', 'a\r\nb\r\nlast\r\nnew'), 'a\r\nb\nlast\nnew');
  assert.equal(keepLineEnds('a\r\nb\nlast', 'a\r\nb\r\nlast\r\n'), 'a\r\nb\nlast\n');
  // The last line end taken away.
  assert.equal(keepLineEnds('a\r\nb\nc\n', 'a\nb\nc'), 'a\r\nb\nc');
});

test('a change of every line end the user chose is made', () => {
  // To CRLF, which no editor writes for a file that has LF in most of its lines, with an edit or without.
  assert.equal(keepLineEnds('a\nb\nc\r\n', 'a\r\nb\r\nc\r\nd\r\n'), 'a\r\nb\r\nc\r\nd\r\n');
  // To LF, when the line ends are all that changed.
  assert.equal(keepLineEnds('a\r\nb\r\nc\n', 'a\nb\nc\n'), 'a\nb\nc\n');
  assert.equal(keepLineEnds('a\r\nb\r\nlone\rcr\n', 'a\nb\nlone\ncr\n'), 'a\nb\nlone\ncr\n');
});

test('an editor that keeps the kind it opened the file with goes on keeping the ends, though most lines now have another', () => {
  const opened = 'a\r\nb\r\nc\r\nd\ne\n';
  // Two lines of CRLF go: the file now has LF in most of its lines, and the editor still writes CRLF.
  const first = keepLineEnds(opened, 'c\r\nd\r\ne\r\n');
  assert.equal(first, 'c\r\nd\ne\n');
  const second = keepLineEnds(first, 'c\r\nd\r\ne!\r\n');
  assert.equal(second, 'c\r\nd\ne!\n');
  assert.equal(keepLineEnds(second, 'c\r\nd\r\ne!!\r\n'), 'c\r\nd\ne!!\n');
});

test('a choice made along with an edit is not taken for the kind the editor writes by itself: the next save makes it', () => {
  const kept = keepLineEnds('w\r\nx\r\ny\n', 'w\nX\ny\n');
  assert.equal(kept, 'w\r\nX\r\ny\n');
  assert.equal(keepLineEnds(kept, 'w\nX\ny\n'), 'w\nX\ny\n');
});

test('a kind the user chose is written at once, also the one most lines have, and with an edit', () => {
  const disk = 'a\r\nb\r\nc\r\nd\n';
  assert.equal(
    savingChosen(true, () => keepLineEnds(disk, 'a\r\nb\r\nc\r\nd\r\n')),
    'a\r\nb\r\nc\r\nd\r\n',
  );
  assert.equal(
    savingChosen(true, () => keepLineEnds('w\r\nx\r\ny\n', 'w\nX\ny\n')),
    'w\nX\ny\n',
  );
  // Without the field of the editor, as an older caller sends it, what is sent is judged as before.
  assert.equal(
    savingChosen(undefined, () => keepLineEnds(disk, 'a\r\nb\r\nc\r\nd\r\n')),
    disk,
  );
  // A phone offers no kind, whatever it says.
  assert.equal(
    savingFor('phone', () => savingChosen(true, () => keepLineEnds(disk, 'a\nb\nc\nd\n'))),
    disk,
  );
});

test('only the latest files written like that are remembered', () => {
  const flipped = (n) => keepLineEnds(`a\r\nb\r\nc${n}\r\nd\ne\n`, `c${n}\r\nd\r\ne\r\n`);
  const first = flipped(100);
  for (let n = 101; n < 140; n += 1) flipped(n);
  assert.equal(keepLineEnds(first, 'c100\r\nd\r\ne!\r\n'), 'c100\r\nd\r\ne!\r\n');
});

test('with too many changes to tell apart, the lines between are taken as replaced one for one', () => {
  const endOf = (at) => (at % 2 ? '\n' : '\r\n');
  const ends = Array.from({ length: 1000 }, (_, at) => endOf(at));
  const body = (word) => ends.map((end, at) => word.concat(' ', String(at), end)).join('');
  const disk = 'head\r\n'.concat(body('old'), 'tail\n');
  const edited = asEditor('head\r\n'.concat(body('new'), 'tail\n'), '\n');
  assert.equal(keepLineEnds(disk, edited), 'head\r\n'.concat(body('new'), 'tail\n'));
});

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-line-save-')));
  t.after(() => rmrf(dir));
  return dir;
}

function mixedFile(t, name = 'a.md') {
  const file = path.join(folder(t), name);
  fs.writeFileSync(file, MIXED);
  return file;
}

const EDITED = `${asEditor(MIXED, '\n')} Z`;
const read = (file) => fs.readFileSync(file, 'utf8');

/** The handlers a register() puts on a stand-in for ipcMain, called as a window calls them. */
function handlers(register, ctx) {
  const table = new Map();
  register({ handle: (channel, run) => table.set(channel, run) }, ctx);
  return (channel, ...args) => table.get(channel)(undefined, ...args);
}

test('a save over the version read keeps the line ends, and answers the version of what it wrote', (t) => {
  const file = mixedFile(t);
  assert.equal(saveText(file, 'mine', sha1Hex(Buffer.from('other'))).code, 'CHANGED');
  assert.equal(read(file), MIXED, 'a file changed since is not written');
  assert.deepEqual(saveText(file, EDITED, sha1Hex(Buffer.from(MIXED))), { ok: true, version: sha1Hex(Buffer.from(WRITTEN)) });
  assert.equal(read(file), WRITTEN);
  // A file with another name is written where it is.
  const other = `${file}.link`;
  fs.linkSync(file, other);
  fs.writeFileSync(file, MIXED);
  saveText(file, EDITED);
  assert.equal(read(other), WRITTEN);
});

test('a phone writes LF whatever the file has: its save of a text it did not touch changes no byte', async (t) => {
  const file = path.join(folder(t), 'a.txt');
  const mostly = 'a\r\nb\r\nlone\rcr\nlast';
  fs.writeFileSync(file, mostly);
  const api = createRemoteApi({ getHandler: () => null, localMethods: { 'save-listed-file': (_client, ...save) => saveText(...save) } });
  const saveAs = (id) => api.call('save-listed-file', [file, asEditor(mostly, '\n')], { device: { id } });
  assert.equal((await saveAs('a-phone')).result.ok, true);
  assert.equal(read(file), mostly);
  // The terminal calls as the computer and offers LF and CRLF: LF over a text left as it was is the user's choice.
  assert.equal((await saveAs('desktop')).result.ok, true);
  assert.equal(read(file), asEditor(mostly, '\n'));
  // One kind of line end, the phone's save leaves too.
  fs.writeFileSync(file, 'a\r\nb\r\n');
  assert.equal((await api.call('save-listed-file', [file, 'a\nB\n'], { device: { id: 'a-phone' } })).result.ok, true);
  assert.equal(read(file), 'a\r\nB\r\n');
});

test('the window keeps them too: the panel with no version, a memory, a plan', (t) => {
  const panel = mixedFile(t);
  assert.deepEqual(savePanelFile({ path, fs }, panel, EDITED, null), { ok: true });
  assert.equal(read(panel), WRITTEN);
  const memory = mixedFile(t, 'CLAUDE.md');
  assert.deepEqual(handlers(registerMemories, { fs, path, console })('save-memory', memory, EDITED), { ok: true });
  assert.equal(read(memory), WRITTEN);
  const plan = mixedFile(t, 'plan.md');
  const plans = handlers(registerPlans, { fs, path, console, PLANS_DIR: path.dirname(plan), claudeAccounts: { each: (of) => [{ path: of('default') }] } });
  assert.deepEqual(plans('save-plan', plan, EDITED), { ok: true });
  assert.equal(read(plan), WRITTEN);
  // The kind the user chose in the window's editor, on every line.
  fs.writeFileSync(plan, MIXED);
  assert.deepEqual(plans('save-plan', plan, asEditor(MIXED, '\n'), { eolChosen: true }), { ok: true });
  assert.equal(read(plan), asEditor(MIXED, '\n'));
});

test('the brief keeps the line ends of each of its two files', (t) => {
  const root = folder(t);
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'a\r\nb\nc\n');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'a\nb\r\nc\n');
  assert.equal(writeBrief(root, 'a\nb\nC\n'), null);
  assert.equal(read(path.join(root, 'CLAUDE.md')), 'a\r\nb\nC\n');
  assert.equal(read(path.join(root, 'AGENTS.md')), 'a\nb\r\nC\n');
});

test('the editor of a change keeps them, and answers the version of what it wrote', { skip: !haveGit && 'git not installed' }, async (t) => {
  const repo = fs.realpathSync(await makeRepo('axiboard-line-edit-'));
  t.after(() => rmrf(repo));
  const file = path.join(repo, 'f.txt');
  fs.writeFileSync(file, MIXED);
  const opened = await git.readEditableFile(repo, 'f.txt');
  const saved = await git.saveEditedFile(repo, 'f.txt', EDITED, opened.version);
  assert.equal(read(file), WRITTEN);
  assert.equal((await git.readEditableFile(repo, 'f.txt')).version, saved.version);
});
