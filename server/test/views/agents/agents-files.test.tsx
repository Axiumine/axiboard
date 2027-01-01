// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of Agents & Squads: written to a path, read back with what they would bring, and the way to the
// defaults; and the walk to a file.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pickFile } from '../../../src/views/agents/file-pick';
import { fakeShell } from '../../support/shell-fake';
import { answer, notice, titleOfDialog } from '../screen';
import { engine, open } from './fixtures';
import { CATALOG, squads } from './library-fixtures';
import { wait } from '../support/pick';

const folder = mkdtempSync(join(tmpdir(), 'axiboard-files-'));
const source = join(folder, 'squads.json');
const large = join(folder, 'large.json');
writeFileSync(source, '{"squads":[]}');
writeFileSync(large, 'x'.repeat(8 * 1024 * 1024 + 1));
mkdirSync(join(folder, 'sub'));
symlinkSync(join(folder, 'sub'), join(folder, 'to-sub'));
symlinkSync(source, join(folder, 'to-file'));
symlinkSync(join(folder, 'nowhere'), join(folder, 'broken'));
after(() => rmSync(folder, { recursive: true, force: true }));

const item = (over: object = {}) => ({ what: 'squad', id: 'interface-squad', name: 'Interface squad', status: 'new', files: [{ path: 'squad.json', text: 'The squad text' }], warnings: ['It starts sessions'], notes: ['One member waits'], ...over });
const preview = (over: object = {}) => ({ token: 't1', items: [item(), item({ what: 'agent', id: 'a1', name: 'Reviewer', status: 'replaces', files: [], warnings: [], notes: [] }), item({ id: 'same', status: 'same' })], wrong: [{ what: 'agent', name: 'bad', reason: 'No name' }], ...over });

const answers = (over: Record<string, unknown> = {}) => ({
  'get-agent-catalog': CATALOG,
  'get-agent-squads': squads(),
  'get-changed-agents': [],
  'get-agents-file': { text: '{"agents":[]}', count: 2 },
  'list-folders': { path: folder, parent: null, folders: [] },
  'list-project-directory': { ok: true, entries: [{ name: 'squads.json', type: 'file' }] },
  'read-agents-file': preview(),
  'import-agents-file': { agents: 1, squads: 1 },
  'restore-default-agents': { restored: 1 },
  'restore-default-squads': { ok: true },
  ...over,
});

/** The view reads and writes real files, which take the time the disk takes. */
async function until(screen: Awaited<ReturnType<typeof open>>, done: () => boolean): Promise<void> {
  for (let left = 300; left > 0 && !done(); left -= 1) await screen.run(() => wait(10));
}

const holds = (file: string, text: string): boolean => existsSync(file) && readFileSync(file, 'utf8') === text;

async function files(over: Record<string, unknown> = {}) {
  const link = engine({ 'get-agent-profiles': [] }, answers(over));
  const screen = await open('agents.settings', { focusOn: { tab: 'files' } }, link);
  return { link, screen };
}

test('each kind has its export, its import and the way back to the defaults', async () => {
  const { screen } = await files();
  const frame = await screen.frame();
  assert.match(frame, /Squads as JSON · Export…/);
  assert.match(frame, /Agents as JSON · Import…/);
  assert.match(frame, /The squads of Axiboard are as it brings them\./);
  assert.match(frame, /The agents of the catalog are as it brings them\./);
});

test('an export names what it writes and where, and writes over a file only after a second yes', async () => {
  const { screen } = await files();
  const out = join(folder, 'out.json');
  await screen.press('return');
  await answer(screen, 'here');
  await answer(screen, 'out.json');
  assert.equal(titleOfDialog(screen), `Write ${out}?`);
  await answer(screen, true);
  await until(screen, () => holds(out, '{"agents":[]}'));
  assert.equal(readFileSync(out, 'utf8'), '{"agents":[]}');
  assert.match(await screen.frame(), /Exported 2 squads\./);
  writeFileSync(out, 'mine');
  for (const replace of [false, true]) {
    await screen.press('return');
    await answer(screen, 'here');
    await answer(screen, 'out.json');
    await answer(screen, true);
    await until(screen, () => titleOfDialog(screen) !== undefined);
    assert.equal(titleOfDialog(screen), 'Replace out.json?');
    await answer(screen, replace);
    const now = replace ? '{"agents":[]}' : 'mine';
    await until(screen, () => holds(out, now));
    assert.equal(readFileSync(out, 'utf8'), now);
  }
});

test('an export left at any step writes nothing', async () => {
  const { screen } = await files();
  await screen.press('down', 'down', 'down', 'return');
  await answer(screen, null);
  for (const name of [null, ' ']) {
    await screen.press('return');
    await answer(screen, 'here');
    await answer(screen, name);
  }
  await screen.press('return');
  await answer(screen, 'here');
  await answer(screen, 'never.json');
  await answer(screen, false);
  assert.throws(() => readFileSync(join(folder, 'never.json')));
});

test('a folder that cannot be written to is said', async () => {
  const { screen } = await files({ 'list-folders': { path: join(folder, 'gone'), parent: null, folders: [] } });
  await screen.press('return');
  await answer(screen, 'here');
  await answer(screen, 'out.json');
  await answer(screen, true);
  await until(screen, () => notice(screen) !== undefined);
  assert.match(notice(screen) ?? '', /ENOENT/);
});

test('a pasted text shows what it would bring, and brings it only after a yes', async () => {
  const { screen, link } = await files();
  await screen.press('down', 'return');
  await answer(screen, 'paste');
  await answer(screen, '{"squads":[]}');
  const frame = await screen.frame();
  assert.match(frame, /1 new · 1 replaced · 1 as they are here already · 1 not imported/);
  assert.match(frame, /bad: No name/);
  assert.match(frame, /Interface squad · Squad · new/);
  assert.match(frame, /It starts sessions/);
  assert.match(frame, /An agent that comes from a file waits for your approval/);
  await screen.press('f');
  await answer(screen, 'squad:interface-squad:squad.json');
  assert.match(await screen.frame(), /The squad text/);
  await screen.press('escape', 'i');
  await answer(screen, false);
  assert.equal(link.callsOf('import-agents-file').length, 0);
  await screen.press('i');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('import-agents-file'), [['t1']]);
  assert.match(await screen.frame(), /Imported 1 squad and 1 agent\./);
});

test('with nothing to change there is nothing to import, and escape chooses another', async () => {
  const { screen } = await files({ 'read-agents-file': preview({ items: [item({ status: 'same' })], wrong: [] }) });
  await screen.press('down', 'return');
  await answer(screen, 'paste');
  await answer(screen, '{}');
  assert.ok(!screen.hints().some((hint) => hint.label === 'import'));
  await screen.press('escape');
  assert.match(await screen.frame(), /Squads as JSON · Export…/);
});

test('a file is picked and read; leaving, or a blank text, reads nothing', async () => {
  const { screen, link } = await files();
  await screen.press('down', 'return');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, 'paste');
  await answer(screen, '  ');
  await screen.press('return');
  await answer(screen, 'file');
  await answer(screen, null);
  assert.equal(link.callsOf('read-agents-file').length, 0);
  await screen.press('return');
  await answer(screen, 'file');
  await answer(screen, `f:${source}`);
  await until(screen, () => link.callsOf('read-agents-file').length > 0);
  assert.deepEqual(link.callsOf('read-agents-file'), [['{"squads":[]}']]);
});

test('a file too large, and a text that is refused, are said', async () => {
  const { screen, link } = await files({ 'read-agents-file': { error: 'Not JSON' } });
  await screen.press('down', 'return');
  await answer(screen, 'file');
  await answer(screen, `f:${large}`);
  await until(screen, () => notice(screen) !== undefined);
  assert.equal(notice(screen), 'This file is too large for a list of agents or of squads.');
  await screen.press('return');
  await answer(screen, 'file');
  await answer(screen, `f:${join(folder, 'sub')}`);
  await until(screen, () => notice(screen) === 'That is not a file.');
  assert.equal(notice(screen), 'That is not a file.');
  await screen.press('return');
  await answer(screen, 'paste');
  await answer(screen, '{');
  assert.equal(notice(screen), 'Not JSON');
  assert.equal(link.callsOf('read-agents-file').length, 1);
});

test('the defaults come back only where something changed, after a yes', async () => {
  const same = await files();
  await same.screen.press('down', 'down', 'return');
  await same.screen.press('down', 'down', 'down', 'return');
  assert.equal(titleOfDialog(same.screen), undefined);
  const { screen, link } = await files({ 'get-agent-squads': squads(undefined, 1), 'get-changed-agents': ['a1'] });
  await screen.press('down', 'down', 'return');
  await answer(screen, true);
  assert.equal(link.callsOf('restore-default-squads').length, 1);
  await screen.press('down', 'down', 'down', 'return');
  assert.equal(titleOfDialog(screen), 'Restore the agents of the catalog?');
  await answer(screen, false);
  await screen.press('return');
  await answer(screen, true);
  assert.equal(link.callsOf('restore-default-agents').length, 1);
});

const LISTS: Readonly<Record<string, object>> = {
  [folder]: {
    ok: true,
    entries: [
      { name: 'sub', type: 'directory' },
      { name: 'to-sub', type: 'other' },
      { name: 'to-file', type: 'other' },
      { name: 'broken', type: 'other' },
      { name: 'squads.json', type: 'file' },
    ],
  },
  [join(folder, 'sub')]: { ok: true, entries: [] },
};

const walker = (replies: unknown[]) => fakeShell({ 'list-folders': { path: folder }, 'list-project-directory': (path: string) => LISTS[path] ?? { ok: false, error: 'no' } }, replies);

const titles = (shell: ReturnType<typeof walker>, at: number): string[] => (shell.asked[at]?.choices ?? []).map((one) => one.title);

test('the walk to a file goes into folders and up, follows links and stays where a folder cannot be read', async () => {
  const shell = walker([`d:${join(folder, 'sub')}`, 'up', `d:${join(folder, 'gone')}`, `f:${source}`]);
  assert.equal(await pickFile(shell.link, shell.dialogs, 'Choose'), source);
  assert.deepEqual(titles(shell, 0), ['.. (up)', 'sub/', 'to-sub/', 'to-file', 'squads.json']);
  assert.deepEqual(titles(shell, 1), ['.. (up)']);
  assert.deepEqual(titles(shell, 3), titles(shell, 0));
  assert.deepEqual(shell.noticed, [`${join(folder, 'gone')} cannot be read`]);
});

test('a home folder that cannot be read offers only the way up, and leaving picks nothing', async () => {
  const shell = fakeShell({ 'list-folders': { path: '/nowhere/at/all' }, 'list-project-directory': null }, [null]);
  assert.equal(await pickFile(shell.link, shell.dialogs, 'Choose'), null);
  assert.deepEqual(titles(shell, 0), ['.. (up)']);
  const top = fakeShell({ 'list-folders': { path: '/' }, 'list-project-directory': { ok: true, entries: [] } }, [null]);
  await pickFile(top.link, top.dialogs, 'Choose');
  assert.deepEqual(titles(top, 0), []);
});

test('a path can be written in the filter', async () => {
  const { screen } = await files();
  await screen.press('down', 'return');
  await answer(screen, 'file');
  const [asked] = screen.hosts.dialogs.asked.get();
  const typed = (path: string) => (asked?.kind === 'pick' ? asked.typed?.(path) : undefined);
  assert.equal(typed('relative.json'), null);
  assert.equal(typed(source)?.id, `f:${source}`);
  assert.match(typed('~/x.json')?.title ?? '', /^Use \/.*x\.json$/);
});
