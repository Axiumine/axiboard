// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's change marks: measured from git's staged copy, else from the text as opened, and from the last save.
import { getTreeSitterClient, type TextareaRenderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { useState, type ReactNode, type RefObject } from 'react';
import { useMarkBase } from '../../../src/views/files/use-mark-base';
import { useChangeMarks } from '../../../src/views/files/use-marks';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, renderView, type Rendered } from '../../support/render-view';
import { notice, pause, viewOf } from '../screen';
import { V1, V2 } from '../fixtures';

after(() => getTreeSitterClient().destroy());

const editor = viewOf(VIEWS, 'files.editor');
const text = (content: string) => ({ ok: true, previewType: 'text', content, version: V1 });
const saved = { ok: true, version: V2 };

async function open(t: TestContext, content: string, base: unknown): Promise<Rendered> {
  const link = createFakeLink({ 'read-project-file': text(content), 'save-project-file': saved }, { computer: { 'get-file-change-base': { base } } });
  const screen = await renderView(editor, { projectId: 'p1', folder: '/w', focusOn: { path: 'notes.unknown' } }, link, { width: 120 });
  t.after(() => screen.destroy());
  await pause(screen, 400);
  return screen;
}

const marked = async (screen: Rendered): Promise<string> => {
  await pause(screen, 400);
  return screen.frame();
};

test('each line changed from the staged copy has its sign, and the keys go from change to change', async (t) => {
  const screen = await open(t, 'zero\none\nTWO\nthree\nfive\n', 'one\ntwo\nthree\nfour\nfive\n');
  const frame = await screen.frame();
  assert.match(frame, /\+\s*1\s+zero/);
  assert.match(frame, /~\s*3\s+TWO/);
  assert.match(frame, /-\s*5\s+five/);
  await screen.press('ctrl+n', 'ctrl+o');
  assert.match(await screen.frame(), /Before this change:[\s\S]*- two/);
  await screen.press('ctrl+n');
  assert.match(await screen.frame(), /Before this change:[\s\S]*- four/);
  await screen.press('ctrl+p', 'ctrl+p', 'ctrl+o');
  assert.doesNotMatch(await screen.frame(), /Before this change/);
  // On the first line, which is new: taking it back removes it.
  await screen.press('alt+z');
  assert.match(notice(screen) ?? '', /taken back/);
  assert.doesNotMatch(await marked(screen), /zero/);
  await screen.press('alt+z');
  assert.equal(notice(screen), 'The cursor is on no change');
});

test('a long replaced block shows its first lines and how many more', async (t) => {
  const base = Array.from({ length: 8 }, (_, at) => `was ${at}`).join('\n');
  const screen = await open(t, 'now\n', `${base}\n`);
  await screen.press('ctrl+o');
  assert.match(await screen.frame(), /- was 4[\s\S]*… 3 more lines/);
  assert.doesNotMatch(await screen.frame(), /was 5/);
});

test('with no staged copy the marks start from the text as opened, and a save starts them again', async (t) => {
  const screen = await open(t, 'one\n', null);
  await screen.press('ctrl+n');
  assert.equal(notice(screen), 'No changes');
  await screen.type('X');
  assert.match(await marked(screen), /~\s*1\s+Xone/);
  await screen.press('ctrl+s');
  assert.doesNotMatch(await marked(screen), /~\s*1\s+Xone/);
});

test('too many changes are said, and not gone through', async (t) => {
  const lines = (letter: string): string => Array.from({ length: 1000 }, (_, at) => `${letter}${at}`).join('\n');
  const screen = await open(t, lines('a'), lines('b'));
  assert.match(await screen.frame(), /Too many changes to mark\./);
  await screen.press('ctrl+n');
  assert.equal(notice(screen), 'Too many changes to go through');
});

test('a computer that does not give the staged copy leaves the text as opened, and a new file has no marks', async (t) => {
  const link = createFakeLink({ 'read-project-file': text('one\n') });
  const screen = await renderView(editor, { projectId: 'p1', folder: '/w', focusOn: { path: 'a.unknown' } }, link, { width: 120 });
  await screen.type('X');
  assert.match(await marked(screen), /~\s*1\s+Xone/);
  await screen.destroy();
  const missing = createFakeLink({ 'read-project-file': { ok: false, code: 'ENOENT' } });
  const fresh = await renderView(editor, { projectId: 'p1', folder: '/w', focusOn: { path: 'new.unknown', create: '1' } }, missing, { width: 120 });
  t.after(() => fresh.destroy());
  await fresh.type('hi');
  assert.doesNotMatch(await marked(fresh), /\+\s*1\s+hi/);
  assert.ok(!fresh.hints().some((hint) => hint.label === 'next change'));
});

test('a staged copy that was not UTF-8 is not measured from: taking a change back would write its marks', async (t) => {
  const screen = await open(t, 'caf\u00e9\n', 'caf\uFFFD\n');
  await screen.press('alt+z');
  assert.equal(notice(screen), 'The cursor is on no change');
  assert.doesNotMatch(await marked(screen), /\uFFFD/);
});

test('with no textarea there is nothing to go to or take back', async (t) => {
  const area: RefObject<TextareaRenderable | null> = { current: null };
  let run: () => void = () => {};
  function Probe(): ReactNode {
    const marks = useChangeMarks(area, 'base');
    run = () => {
      for (const key of marks.keys) key.run();
    };
    return <text>probe</text>;
  }
  const screen = await renderInShell(<Probe />, createHosts(createFakeLink(), 'x.y', {}), { width: 40, height: 8 });
  t.after(() => screen.destroy());
  await pause(screen, 400);
  await screen.run(() => run());
  assert.equal(notice(screen), undefined);
});

test('the staged copy is read again when the editor takes the keyboard back', async (t) => {
  const staged = ['one\n', 'two\n'];
  const link = createFakeLink({}, { computer: { 'get-file-change-base': () => ({ base: staged.shift() }) } });
  let focus: (on: boolean) => void = () => {};
  function Probe(): ReactNode {
    const [focused, setFocused] = useState(true);
    focus = setFocused;
    const base = useMarkBase({ file: { filePath: '/w/a.unknown' }, focused }, { kind: 'text', content: 'one\n', version: V1 }, null);
    return <text>{`base ${base}`}</text>;
  }
  const screen = await renderInShell(<Probe />, createHosts(link, 'x.y', {}), { width: 40, height: 8 });
  t.after(() => screen.destroy());
  await screen.settle();
  assert.match(await screen.frame(), /base one/);
  await screen.run(() => focus(false));
  assert.match(await screen.frame(), /base two/);
});
