// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A rename that leaves the project, for a paired device (src/main/lsp/rename-plan.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { carryOut, listOf, planOf } = require(srcPaths.file('lsp/rename-plan'));

const edit = (newText) => ({ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText });

function world(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-plan-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'shop');
  fs.mkdirSync(root);
  const file = (name, text = 'one two\n') => {
    fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, name);
  };
  const inside = file('shop/cart.ts');
  const outside = file('lib.ts');
  const uri = (each) => pathToFileURL(each).href;
  const change = (each) => ({ textDocument: { uri: uri(each) }, edits: [edit('ONE')] });
  return { dir, root, inside, outside, file, uri, change };
}

test('the files outside the project and the new names are listed, for a device that shows them', (t) => {
  const { dir, root, inside, outside, uri, change } = world(t);
  const to = path.join(dir, 'shop', 'moved', 'basket.ts');
  const plan = planOf({ documentChanges: [change(inside), change(outside), { kind: 'rename', oldUri: uri(inside), newUri: uri(to) }] });
  const list = listOf([root], plan, true);
  assert.deepEqual(list.files, [{ root, relativePath: 'cart.ts', edits: 1 }]);
  assert.deepEqual(list.outside, [{ path: outside, edits: 1 }]);
  assert.deepEqual(list.moves, [{ from: inside, to }]);
  // One that does not would have its user agree to a part of it.
  assert.match(listOf([root], plan, false).error, /outside the project/);
  assert.match(listOf([root], planOf({ documentChanges: [change(inside), plan.moves.length && { kind: 'rename', oldUri: uri(inside), newUri: uri(to) }] }), false).error, /moves files/);
  const moved = [];
  assert.equal(carryOut(plan, list, (move) => moved.push(move)).applied, true);
  assert.equal(fs.readFileSync(to, 'utf8'), 'ONE two\n');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'ONE two\n');
  assert.equal(fs.existsSync(inside), false);
  assert.deepEqual(moved, [{ from: inside, to }]);
});

test('the token is of the whole list', (t) => {
  const { root, inside, outside, change } = world(t);
  const token = (changes) => listOf([root], planOf({ documentChanges: changes }), true).token;
  assert.notEqual(token([change(inside)]), token([change(inside), change(outside)]));
});

test('nothing is done when a part of the plan cannot be', (t) => {
  const { dir, root, inside, file, uri, change } = world(t);
  const taken = file('shop/taken.ts');
  for (const [from, to] of [
    [inside, taken],
    [path.join(dir, 'gone.ts'), path.join(dir, 'new.ts')],
  ]) {
    const plan = planOf({ documentChanges: [change(inside), { kind: 'rename', oldUri: uri(from), newUri: uri(to) }] });
    assert.match(carryOut(plan, listOf([root], plan, true), assert.fail).error, /cannot take its new name/);
  }
  fs.writeFileSync(taken, Buffer.from([0xff, 0xfe, 0x00]));
  const plan = planOf({ changes: { [uri(taken)]: [edit('x')] } });
  assert.match(carryOut(plan, listOf([root], plan, true), assert.fail).error, /not UTF-8/);
  assert.equal(fs.readFileSync(inside, 'utf8'), 'one two\n');
});

test('a file that cannot be written, or moved after the edits, is said', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, (t) => {
  const { dir, root, inside, uri, change } = world(t);
  fs.chmodSync(inside, 0o400);
  const edits = planOf({ documentChanges: [change(inside)] });
  assert.match(carryOut(edits, listOf([root], edits, true), assert.fail).error, /Could not write/);
  fs.chmodSync(inside, 0o600);
  const shut = path.join(dir, 'shut');
  fs.mkdirSync(shut, { mode: 0o500 });
  const plan = planOf({ documentChanges: [change(inside), { kind: 'rename', oldUri: uri(inside), newUri: uri(path.join(shut, 'in', 'a.ts')) }] });
  assert.match(carryOut(plan, listOf([root], plan, true), assert.fail).error, /could not take its new one/);
});

test('what makes or deletes files, and what names no file, is not a plan', (t) => {
  const { root, inside, uri, change } = world(t);
  for (const other of [{ kind: 'create', uri: uri(inside) }, { kind: 'delete', uri: uri(inside) }, 7]) assert.equal(planOf({ documentChanges: [change(inside), other] }), null);
  assert.deepEqual(planOf(null), { edits: {}, moves: [] });
  assert.match(listOf([root], planOf(undefined), true).error, /Nothing to rename/);
  assert.match(listOf([root], planOf({ changes: { 'untitled:one': [edit('x')] } }), true).error, /outside the project/);
  const home = path.join(os.homedir(), 'notes', 'a.ts');
  assert.deepEqual(listOf([root], planOf({ changes: { [uri(home)]: [edit('x')] } }), true).outside, [{ path: path.join('~', 'notes', 'a.ts'), edits: 1 }]);
});
