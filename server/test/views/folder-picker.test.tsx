// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A folder written in the picker's filter: taken when the computer can read it, refused with the computer's words.
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { test } from 'node:test';
import { pickFolder } from '../../src/views/sessions/folder-picker';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const listing = (path: string, names: readonly string[] = []) => ({ path, parent: '/', folders: names.map((name) => ({ name, path: `${path}/${name}` })) });

const there = new Set(['/srv/repo', `${homedir()}/repo`]);
const answers = {
  'list-folders': (path: unknown) => {
    if (path === undefined) return listing('/srv', ['locked']);
    return typeof path === 'string' && there.has(path) ? listing(path) : { error: 'Folder not found' };
  },
};

async function walking() {
  const link = createFakeLink(answers);
  const hosts = createHosts(link, 'sessions.project', {});
  const screen = await renderInShell(<box />, hosts, { width: 100, height: 30 });
  const picked: (string | null)[] = [];
  await screen.run(() => {
    void pickFolder(link, hosts.dialogs.dialogs).then((path) => picked.push(path));
  });
  return { link, screen, picked };
}

test('a whole path written in the filter is taken, and one from the home folder', async () => {
  for (const [written, taken] of [
    ['/srv/repo', '/srv/repo'],
    ['~/repo', `${homedir()}/repo`],
  ] as const) {
    const { screen, picked } = await walking();
    await screen.type(written);
    await screen.press('return');
    assert.deepEqual(picked, [taken]);
    await screen.destroy();
  }
});

test('a folder the computer cannot read says why and leaves the walk where it was, written or walked into', async () => {
  const { screen, picked } = await walking();
  await screen.type('/nowhere');
  await screen.press('return');
  assert.match(await screen.frame(), /Folder not found/);
  assert.match(await screen.frame(), /locked\//);
  assert.deepEqual(picked, []);
  await screen.type('locked');
  await screen.press('return');
  assert.match(await screen.frame(), /Use \/srv/);
  await screen.press('escape');
  assert.deepEqual(picked, [null]);
  await screen.destroy();
});

test('other text only filters', async () => {
  const { screen } = await walking();
  await screen.type('lock');
  assert.doesNotMatch(await screen.frame(), /Use lock/);
  await screen.press('escape');
  await screen.destroy();
});
