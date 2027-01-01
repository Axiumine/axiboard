// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vim mode as a text and keys: normal, insert and visual mode, motions, operators, counts and the register.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Doc } from '../../../src/views/files/editor-doc';
import { NORMAL, vimKey, type Vim, type VimAct } from '../../../src/views/files/editor-vim';
import { vimName } from '../../../src/views/files/use-vim';

const indent = { insertSpaces: true, size: 2 };

interface Ran {
  readonly vim: Vim;
  readonly doc: Doc;
  readonly acts: VimAct[];
}

/** The keys one after the other, from a cursor; a key that is the text's changes nothing. */
function run(text: string, at: number, keys: string, vim: Vim = NORMAL): Ran {
  let state: Ran = { vim, doc: { text, from: at, to: at }, acts: [] };
  for (const key of keys.split(' ')) {
    const step = vimKey({ vim: state.vim, doc: state.doc, indent }, key === 'space' ? ' ' : key);
    if (step) state = { vim: step.vim, doc: step.doc ?? state.doc, acts: step.act ? [...state.acts, step.act] : state.acts };
  }
  return state;
}

const at = (ran: Ran): number => ran.doc.from;
const text = (ran: Ran): string => ran.doc.text;

const TEXT = 'one two\n  three, four\nfive';

test('motions move by characters, words and lines', () => {
  assert.deepEqual([at(run(TEXT, 0, 'l')), at(run(TEXT, 0, '3 l')), at(run(TEXT, 2, 'h')), at(run(TEXT, 0, 'h'))], [1, 3, 1, 0]);
  assert.deepEqual([at(run(TEXT, 0, 'j')), at(run(TEXT, 8, 'k')), at(run(TEXT, 0, '9 j')), at(run(TEXT, 0, 'k'))], [8, 0, 22, 0]);
  assert.deepEqual([at(run(TEXT, 0, 'w')), at(run(TEXT, 0, '2 w')), at(run(TEXT, 15, 'w')), at(run('ab', 0, 'w'))], [4, 10, 17, 1]);
  assert.deepEqual([at(run(TEXT, 10, 'b')), at(run(TEXT, 17, 'b')), at(run('  a', 2, 'b')), at(run('a', 0, 'b'))], [4, 15, 0, 0]);
  assert.deepEqual([at(run(TEXT, 0, 'e')), at(run(TEXT, 2, 'e')), at(run('a  ', 0, 'e'))], [2, 6, 2]);
  assert.deepEqual([at(run(TEXT, 12, '0')), at(run(TEXT, 12, '^')), at(run(TEXT, 8, '$')), at(run(TEXT, 0, 'G')), at(run(TEXT, 22, 'g g'))], [8, 10, 20, 22, 0]);
  assert.deepEqual([at(run(TEXT, 0, '2 G')), at(run(TEXT, 22, '2 g g')), at(run(TEXT, 0, '1 0 l'))], [10, 10, 6]);
  assert.deepEqual([at(run(TEXT, 0, 'right')), at(run(TEXT, 2, 'left')), at(run(TEXT, 0, 'down')), at(run(TEXT, 8, 'up')), at(run(TEXT, 2, 'home')), at(run(TEXT, 0, 'end')), at(run(TEXT, 2, 'backspace'))], [1, 1, 8, 0, 0, 6, 1]);
  assert.equal(at(run(TEXT, 3, 'z')), 3);
  assert.equal(at(run(TEXT, 3, 'g x')), 3);
});

test('i, a, I, A, o and O write, and Escape comes back', () => {
  assert.deepEqual([run(TEXT, 2, 'i').vim.mode, at(run(TEXT, 2, 'i'))], ['insert', 2]);
  assert.deepEqual([at(run(TEXT, 2, 'a')), at(run(TEXT, 12, 'I')), at(run(TEXT, 0, 'A'))], [3, 10, 7]);
  assert.equal(text(run(TEXT, 10, 'o')), 'one two\n  three, four\n  \nfive');
  const above = run(TEXT, 10, 'O');
  assert.deepEqual([text(above), at(above)], ['one two\n  \n  three, four\nfive', 10]);
  const inserting = run(TEXT, 3, 'i');
  assert.equal(vimKey({ vim: inserting.vim, doc: inserting.doc, indent }, 'x'), null);
  assert.deepEqual([at(run(TEXT, 3, 'i escape')), at(run(TEXT, 0, 'i escape')), run(TEXT, 3, 'i escape').vim.mode], [2, 0, 'normal']);
});

test('Escape with nothing waiting is the editor’s; with a count or an operator it drops them', () => {
  assert.equal(vimKey({ vim: NORMAL, doc: { text: '', from: 0, to: 0 }, indent }, 'escape'), null);
  assert.deepEqual([run('ab', 0, 'd escape').vim.pending, run('ab', 0, '3 escape').vim.count], ['', 0]);
});

test('operators delete, change and yank what a motion covers, or whole lines', () => {
  assert.equal(text(run(TEXT, 0, 'd w')), 'two\n  three, four\nfive');
  assert.equal(text(run(TEXT, 0, 'd e')), ' two\n  three, four\nfive');
  assert.equal(text(run(TEXT, 4, 'd b')), 'two\n  three, four\nfive');
  assert.equal(text(run(TEXT, 0, 'd d')), '  three, four\nfive');
  assert.equal(text(run(TEXT, 22, 'd d')), 'one two\n  three, four');
  assert.equal(text(run(TEXT, 0, '2 d d')), 'five');
  assert.equal(text(run(TEXT, 0, '9 d d')), '');
  assert.equal(text(run(TEXT, 0, 'd j')), 'five');
  assert.equal(text(run(TEXT, 8, 'd G')), 'one two');
  assert.equal(text(run(TEXT, 8, 'd g g')), 'five');
  assert.equal(text(run(TEXT, 0, 'd 2 w')), 'three, four\nfive');
  assert.equal(text(run(TEXT, 0, 'd z')), TEXT);
  assert.equal(text(run(TEXT, 0, 'd g x')), TEXT);
  assert.deepEqual([text(run(TEXT, 10, 'c c')), run(TEXT, 10, 'c c').vim.mode], ['one two\n  \nfive', 'insert']);
  assert.equal(text(run(TEXT, 0, 'c w')), 'two\n  three, four\nfive');
  assert.deepEqual([at(run(TEXT, 4, 'y b')), at(run(TEXT, 2, 'y y'))], [0, 2]);
  assert.equal(text(run('a\nb', 0, '> >')), '  a\nb');
  assert.equal(text(run('    a', 0, '< <')), '  a');
  assert.equal(text(run('a', 0, '< <')), 'a');
});

test('what was taken is put back, after or before', () => {
  assert.equal(text(run('one\ntwo', 0, 'y y p')), 'one\none\ntwo');
  assert.equal(text(run('one\ntwo', 4, 'y y P')), 'one\ntwo\ntwo');
  assert.equal(text(run('ab', 0, 'x p')), 'ba');
  assert.equal(text(run('ab', 1, 'x P')), 'ba');
  assert.equal(text(run('ab', 0, 'p')), 'ab');
  assert.equal(text(run('one two', 0, 'y w $ p')), 'one twoone ');
});

test('x, X, D, C, Y, r, ~ and J change the text at the cursor', () => {
  assert.deepEqual([text(run('abc', 1, 'x')), text(run('abc', 1, 'X')), text(run('abc', 0, '9 x')), text(run('', 0, 'x')), text(run('a', 0, 'X'))], ['ac', 'bc', '', '', 'a']);
  assert.equal(text(run('one two\nx', 4, 'D')), 'one \nx');
  assert.equal(run('one', 1, 'C').vim.mode, 'insert');
  assert.equal(run('one\ntwo', 1, 'Y').vim.register.text, 'one');
  assert.equal(run('one\ntwo', 1, '2 Y').vim.register.text, 'one\ntwo');
  assert.deepEqual([text(run('abc', 1, 'r z')), text(run('', 0, 'r z')), text(run('abc', 1, 'r return'))], ['azc', '', 'abc']);
  assert.deepEqual([text(run('aB', 0, '~ ~')), text(run('', 0, '~')), text(run('\n', 0, '~'))], ['Ab', '', '\n']);
  assert.deepEqual([text(run('a\n  b', 0, 'J')), text(run('a', 0, 'J'))], ['a b', 'a']);
});

test('u, redo, find and the command line are the editor’s to do', () => {
  assert.deepEqual(run('a', 0, 'u ctrl+r / n N :').acts, ['undo', 'redo', 'find', 'next', 'previous', 'ex']);
});

test('visual mode selects, and its operators work on the selection', () => {
  const chosen = run(TEXT, 0, 'v e');
  assert.deepEqual([chosen.vim.mode, chosen.doc.from, chosen.doc.to], ['visual', 0, 3]);
  assert.equal(text(run(TEXT, 0, 'v e d')), ' two\n  three, four\nfive');
  assert.equal(text(run(TEXT, 0, 'v x')), 'ne two\n  three, four\nfive');
  assert.equal(run(TEXT, 0, 'v l c').vim.mode, 'insert');
  assert.equal(run(TEXT, 0, 'v l s').vim.mode, 'insert');
  assert.equal(run(TEXT, 0, 'v l y').vim.register.text, 'on');
  assert.equal(text(run(TEXT, 0, 'V d')), '  three, four\nfive');
  assert.equal(text(run('a\nb\nc', 0, 'V j >')), '  a\n  b\nc');
  assert.equal(text(run('  a', 2, 'V <')), 'a');
  assert.deepEqual([run(TEXT, 2, 'v v').vim.mode, run(TEXT, 2, 'V V').vim.mode, run(TEXT, 2, 'v escape').vim.mode], ['normal', 'normal', 'normal']);
  assert.deepEqual([run(TEXT, 2, 'v V').vim.mode, run(TEXT, 2, 'V v').vim.mode], ['visual line', 'visual']);
  assert.deepEqual([run(TEXT, 0, 'v 2 l').doc.to, run(TEXT, 0, 'v z').vim.mode, run(TEXT, 8, 'v g g').doc.from, run(TEXT, 8, 'v G').doc.from], [3, 'visual', 0, 8]);
  assert.equal(run('', 0, 'v l').doc.to, 0);
});

test('a key is named for Vim, and the app’s own are not', () => {
  const key = (name: string, sequence: string, ctrl = false, meta = false) => vimName({ name, sequence, ctrl, meta });
  assert.deepEqual([key('r', '\u0012', true), key('s', '\u0013', true), key('j', 'j', false, true), key('delete', ''), key('escape', '\u001B'), key('g', 'G'), key('space', ' '), key('f1', '\u001BOP')], ['ctrl+r', null, null, 'x', 'escape', 'G', ' ', null]);
});
