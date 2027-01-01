// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show the log": the end of the file followed and searched, its last lines copied and a copy saved.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createElement } from 'react';
import { HostContext } from '../../../src/ui/host';
import { VIEWS } from '../../../src/views/installers/index';
import { COPY_CHARS, TAIL_BYTES, lastLines, readTail } from '../../../src/views/installers/log-tail';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const LINES = '[2027-01-01 10:00:00.000] [info]  started\n[2027-01-01 10:00:01.000] [warn]  slow disk\n[2027-01-01 10:00:02.000] [error] no route\n';

function folder(t: TestContext): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-log-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}

test('a line is a row, with its level, and the same file is not read twice', async (t) => {
  const file = path.join(folder(t), 'main.log');
  fs.writeFileSync(file, LINES);
  const first = await readTail(file, undefined);
  assert.deepEqual(
    first.rows.map(({ tone }) => tone),
    [undefined, 'warning', 'danger'],
  );
  assert.equal(await readTail(file, first), first);
  fs.appendFileSync(file, 'no newline at its end');
  const grown = await readTail(file, first);
  assert.deepEqual([grown.rows.length, grown.rows.at(-1)?.text], [4, 'no newline at its end']);
  assert.equal(grown.rows[1]?.id, first.rows[1]?.id);
});

test('of a long file the end is read, from its first whole line', async (t) => {
  const file = path.join(folder(t), 'main.log');
  fs.writeFileSync(file, `${'a'.repeat(TAIL_BYTES)}\nlast\n`);
  assert.deepEqual(
    (await readTail(file, undefined)).rows.map(({ text }) => text),
    ['last'],
  );
});

test('the last lines that fit are copied whole', () => {
  const rows = ['one', 'two', 'three'].map((text) => ({ id: text, text, under: [] }));
  assert.deepEqual(lastLines(rows, 10), ['two', 'three']);
  assert.deepEqual(lastLines(rows), ['one', 'two', 'three']);
  assert.deepEqual(lastLines([{ id: 'l', text: 'x'.repeat(COPY_CHARS), under: [] }]), []);
});

async function open(t: TestContext, dataDir: string): Promise<Rendered> {
  const definition = VIEWS.find(({ id }) => id === 'installers.log');
  assert.ok(definition);
  const View = definition.component;
  const hosts = createHosts(createFakeLink(), definition.id, {});
  const screen = await renderInShell(<HostContext.Provider value={{ dataDir, ring: () => undefined }}>{createElement(View, { target: {}, focused: true })}</HostContext.Provider>, hosts, { width: 120 });
  t.after(screen.destroy);
  return screen;
}

/** Until the file has been read, which takes as long as the disk does. */
async function until(screen: Rendered, text: string): Promise<void> {
  while (!(await screen.frame()).includes(text)) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function logIn(dataDir: string): string {
  const file = path.join(dataDir, 'server', 'logs', 'main.log');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, LINES);
  return file;
}

test('the log is shown with its path, followed, copied and saved as a copy', async (t) => {
  const dataDir = folder(t);
  const file = logIn(dataDir);
  const home = folder(t);
  const copy = path.join(home, 'copy.txt');
  const screen = await open(t, dataDir);
  await until(screen, 'no route');
  assert.ok((await screen.frame()).includes(file));
  for (const key of ['y', 'p']) {
    await screen.press(key);
    assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
  }
  await screen.press('s');
  await screen.press('ctrl+u');
  await screen.type(copy);
  await screen.press('return');
  await until(screen, 'Saved ');
  assert.equal(fs.readFileSync(copy, 'utf8'), LINES);
  // A file that is there is not written over.
  await screen.press('s');
  await screen.press('ctrl+u');
  await screen.type(copy);
  await screen.press('return');
  await until(screen, 'EEXIST');
  await screen.press('s', 'escape');
  assert.equal(fs.readFileSync(copy, 'utf8'), LINES);
});

test('a log that cannot be read says why', async (t) => {
  const screen = await open(t, folder(t));
  await until(screen, 'ENOENT');
});
