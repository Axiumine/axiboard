// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file asked for with open_in_axiboard while the terminal is typed in waits: a line says it, and it opens when the
// user asks, or stops typing.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { IN_USE_MS, noteTyped, rekeyShows, sessionShows, showsOf } from '../../src/ui/agent-shows';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { TerminalFront } from '../../src/views/terminal/agent-events';
import { createQuietFiles } from '../../src/views/terminal/quiet-files';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell } from '../support/render-view';

const DATA: LiveSessions = { projects: [], folders: [], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => {} };

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

function fake(): FakeLink {
  const link: FakeLink = createFakeLink(
    {
      'fit-terminal': { cols: 80, rows: 24 },
      'attach-terminal': (id: unknown) => {
        link.emit('terminal-reset', id, 'prompt> ', 0, null);
        return { seq: 0 };
      },
      'terminal-input': true,
      // None of them waits for an answer.
      'get-session-states': [],
      'detach-terminal': true,
      'unfit-terminal': null,
      'set-viewing': true,
      'list-pending-diffs': [],
    },
    { computer: { 'read-file-for-panel': (path: string) => ({ ok: true, previewType: 'text', content: `text of ${path}\n`, version: 'v1' }), 'watch-file': { ok: true }, 'unwatch-file': { ok: true } } },
  );
  return link;
}

async function panel() {
  const link = fake();
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(
    <>
      <TerminalFront target={{ sessionId: 's' }} data={DATA} />
      <SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={() => {}} />
    </>,
    hosts,
    { width: 160, height: 24 },
  );
  shown.add(screen);
  const offered = () => hosts.stores.commands.offered.get().flat();
  return {
    ...screen,
    link,
    open: (filePath: string) => screen.run(() => link.emit('mcp-open-file', 's', { filePath })),
    has: (id: string) => offered().some((one) => one.id === id),
    command: (id: string) =>
      screen.run(() =>
        offered()
          .find((one) => one.id === id)
          ?.run(),
      ),
    typed: () =>
      link
        .callsOf('terminal-input')
        .map(([, data]) => data)
        .filter((data) => typeof data === 'string' && !data.startsWith('\u001b')),
  };
}

test('while the terminal is typed in, a file asked for waits behind a line, and the command opens it', async () => {
  const screen = await panel();
  await screen.type('x');
  await screen.open('/w/a.ts');
  assert.match(await screen.frame(), /↗ Asks to show a\.ts · ctrl\+\] i/);
  assert.doesNotMatch(await screen.frame(), /text of/);
  await screen.open('/w/b.ts');
  assert.match(await screen.frame(), /↗ Asks to show 2 files/);
  await screen.command('terminal-panel');
  assert.match(await screen.frame(), /text of \/w\/b\.ts/);
  assert.doesNotMatch(await screen.frame(), /Asks to show/);
  // Asked for, the panel has the keyboard.
  await screen.type('z');
  assert.deepEqual(screen.typed(), ['x']);
});

test('closing the panel says no to the files that wait', async () => {
  const screen = await panel();
  assert.equal(screen.has('terminal-panel-close'), false);
  await screen.type('x');
  await screen.open('/w/a.ts');
  await screen.command('terminal-panel-close');
  assert.doesNotMatch(await screen.frame(), /Asks to show|text of/);
  assert.deepEqual(sessionShows(showsOf(screen.link).get(), 's').held, []);
});

test('a file that waits opens by itself once nothing was typed for a while', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const link = createFakeLink();
  const mine = () => sessionShows(showsOf(link).get(), 's');
  const quiet = createQuietFiles(link);
  noteTyped(link, 's');
  quiet.hold('s', { filePath: '/w/a.ts' });
  t.mock.timers.tick(IN_USE_MS - 1);
  // Typed again: it waits from there.
  noteTyped(link, 's');
  quiet.hold('s', { filePath: '/w/a.ts', line: 2 });
  t.mock.timers.tick(IN_USE_MS - 1);
  assert.deepEqual([mine().files.length, mine().held.length], [0, 1]);
  noteTyped(link, 's');
  t.mock.timers.tick(1);
  assert.deepEqual([mine().files.length, mine().held.length], [0, 1]);
  t.mock.timers.tick(IN_USE_MS);
  assert.deepEqual([mine().files, mine().held, mine().active], [[{ filePath: '/w/a.ts', line: 2 }], [], '/w/a.ts']);
});

test('what stops listening opens nothing any more, and a quiet terminal gets its file at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const link = createFakeLink();
  const quiet = createQuietFiles(link);
  quiet.hold('quiet', { filePath: '/w/a.ts' });
  assert.equal(sessionShows(showsOf(link).get(), 'quiet').files.length, 1);
  noteTyped(link, 's');
  quiet.hold('s', { filePath: '/w/b.ts' });
  quiet.stop();
  t.mock.timers.tick(IN_USE_MS * 2);
  assert.equal(sessionShows(showsOf(link).get(), 's').files.length, 0);
});

test('a session that gets another id while its file waits still gets it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const link = createFakeLink();
  const quiet = createQuietFiles(link);
  const mine = (id: string) => sessionShows(showsOf(link).get(), id);
  noteTyped(link, 'old');
  quiet.hold('old', { filePath: '/w/a.ts' });
  // Nothing waits for one that was never heard of.
  quiet.rekey('other', 'new');
  rekeyShows(link, 'old', 'new');
  t.mock.timers.setTime(IN_USE_MS);
  quiet.rekey('old', 'new');
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual([mine('new').files, mine('new').held], [[{ filePath: '/w/a.ts' }], []]);
  quiet.stop();
});

test('the renaming of a session reaches the files that wait', async () => {
  const screen = await panel();
  await screen.type('x');
  await screen.open('/w/a.ts');
  // Quiet since long ago; the shell has moved what is held to the new id.
  noteTyped(screen.link, 's', 0);
  rekeyShows(screen.link, 's', 'next');
  await screen.run(() => screen.link.emit('session-forked', 's', 'next'));
  await screen.run(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
  assert.equal(sessionShows(showsOf(screen.link).get(), 'next').files.length, 1);
});
