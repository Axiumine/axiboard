// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a terminal keeps and shows beside itself: the opened files over a restart, the last output of a session that
// died, the note of a pane that is back from Later, and the limit in the session's header.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { rekeyShows } from '../../src/ui/agent-shows';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { PaneNote } from '../../src/views/alerts/resume-card';
import { headerParts, type HeaderFacts } from '../../src/views/sessions/header-model';
import { SessionHeader } from '../../src/views/sessions/session-header';
import { TerminalFront } from '../../src/views/terminal/agent-events';
import { NOT_RUNNING } from '../../src/views/terminal/attachment';
import { keepOutput, MOST_KEPT, outputsOf, rekeyOutput } from '../../src/views/terminal/last-output';
import { PANEL_TABS } from '../../src/views/terminal/panel-tabs';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell, type Hosts } from '../support/render-view';
import { PROJECT } from './fixtures';

const DATA: LiveSessions = {
  projects: [{ ...PROJECT, id: 'p', name: 'Harbor', root: '/w' }],
  folders: [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 's', projectPath: '/w', name: 'Fix the tide', projectId: 'p' }] }],
  live: {},
  notices: { ready: new Set(), attention: new Set() },
  confirmations: [],
  loading: false,
  error: null,
  reload: () => {},
};

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

const over = (): Promise<never> => Promise.reject(new Error(NOT_RUNNING));

function engine(extra: Answers = {}, output = 'prompt> '): FakeLink {
  const link: FakeLink = createFakeLink(
    {
      'fit-terminal': { cols: 80, rows: 24 },
      'attach-terminal': (id: unknown) => {
        link.emit('terminal-reset', id, output, 0, null);
        return { seq: 0 };
      },
      'detach-terminal': true,
      'unfit-terminal': null,
      'set-viewing': true,
      'list-pending-diffs': [],
      ...extra,
    },
    { computer: { 'read-file-for-panel': (path: string) => ({ ok: true, previewType: 'text', content: `text of ${path}\n`, version: 'v1' }), 'watch-file': { ok: true }, 'unwatch-file': { ok: true } } },
  );
  return link;
}

async function draw(link: FakeLink, hosts: Hosts = createHosts(link, 'terminal.live', { sessionId: 's' })) {
  const screen = await renderInShell(
    <>
      <TerminalFront target={{ sessionId: 's' }} data={DATA} />
      <SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={() => {}} />
    </>,
    hosts,
    { width: 160, height: 24 },
  );
  shown.add(screen);
  return screen;
}

test('the files open beside a terminal come back after a restart, and what changes is kept', async () => {
  const link = engine();
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  const kept = () => hosts.stores.preferences.get(PANEL_TABS);
  hosts.stores.preferences.set(PANEL_TABS, { s: { files: ['/w/a.ts'], active: '/w/a.ts', closed: false } });
  const screen = await draw(link, hosts);
  assert.match(await screen.frame(), /text of \/w\/a\.ts/);
  await screen.run(() => link.emit('mcp-open-file', 's', { filePath: '/w/b.ts' }));
  assert.deepEqual(kept(), { s: { files: ['/w/a.ts', '/w/b.ts'], active: '/w/b.ts', closed: false } });
  await screen.run(() => rekeyShows(link, 's', 't'));
  assert.deepEqual(Object.keys(kept()), ['t']);
});

test('what was kept of the tabs is read with what makes no sense left out', () => {
  assert.equal(PANEL_TABS.read('tabs'), undefined);
  assert.deepEqual(PANEL_TABS.read({ a: { files: ['/w/a', 7], active: '/w/other', closed: true }, b: { files: [] }, c: 'no', d: { files: ['/w/d', '/w/e'], active: '/w/d' } }), {
    a: { files: ['/w/a'], active: '/w/a', closed: true },
    d: { files: ['/w/d', '/w/e'], active: '/w/d', closed: false },
  });
});

test('a session that ended while it was on no screen shows what it wrote last', async () => {
  const link = engine({ 'fit-terminal': over, 'attach-terminal': over });
  const screen = await draw(link);
  assert.match(await screen.frame(), /not running/);
  await screen.run(() => link.emit('session-last-output', 7, 'nobody'));
  await screen.run(() => link.emit('session-last-output', 's', 'the last words\r\n'));
  assert.match(await screen.frame(), /the last words/);
  await screen.run(() => link.emit('session-last-output', 's', null));
  assert.equal(outputsOf(link).get().size, 0);
});

test('a session that dies on screen says why under what it wrote', async () => {
  const link = engine();
  const screen = await draw(link);
  await screen.run(() => link.emit('process-exited', 's', 1, undefined, false));
  assert.match(await screen.frame(), /prompt>[\s\S]*session exited \(code 1\)/);
  await screen.run(() => link.emit('session-last-output', 's', 'something else'));
  assert.doesNotMatch(await screen.frame(), /something else/);
});

test('only so many last outputs are kept, and a new id takes its own along', () => {
  const link = createFakeLink();
  for (let at = 0; at <= MOST_KEPT; at += 1) keepOutput(link, `s${at}`, `out ${at}`);
  assert.equal(outputsOf(link).get().has('s0'), false);
  const before = outputsOf(link).get();
  keepOutput(link, 'never', null);
  rekeyOutput(link, 'never', 'other');
  assert.equal(outputsOf(link).get(), before);
  rekeyOutput(link, 's1', 'real');
  assert.deepEqual([outputsOf(link).get().get('real'), outputsOf(link).get().has('s1')], ['out 1', false]);
});

test('a pane that is not in front has its own note, until got it', async () => {
  const note = { note: 'look at the logs', lastSentence: '', files: [], pullRequests: [] };
  const link = createFakeLink({ 'get-agent-resume-note': note, 'dismiss-agent-resume-note': { ok: true } });
  const pressed: string[] = [];
  const screen = await renderInShell(<PaneNote sessionId="s2" onPress={() => pressed.push('pane')} />, createHosts(link, 'terminal.live', { sessionId: 's' }), { width: 60, height: 12 });
  shown.add(screen);
  assert.match(await screen.frame(), /Back from Later · Got it[\s\S]*Your note: look at the logs/);
  await screen.click('Your note');
  assert.deepEqual(pressed, ['pane']);
  link.answer('get-agent-resume-note', null);
  await screen.click('Got it');
  assert.deepEqual(link.callsOf('dismiss-agent-resume-note'), [['s2']]);
  assert.deepEqual(pressed, ['pane']);
  assert.doesNotMatch(await screen.frame(), /Back from Later/);
});

const FACTS: HeaderFacts = { mark: '●', tone: 'ok', words: 'working', agent: undefined, name: 'Fix the tide', cli: 'Claude', project: 'Harbor', branch: 'main', context: undefined };

test('the header says the limit, and shorter where there is no room', () => {
  const text = (room: number) => headerParts({ ...FACTS, limit: 'Claude limit' }, room).find((part) => part.id === 'limit')?.text;
  assert.equal(text(120), '! Claude limit');
  assert.equal(text(36), '! limit');
  assert.equal(
    headerParts(FACTS, 120).some((part) => part.id === 'limit'),
    false,
  );
});

test('a click on the limit in the header opens what can be done at it', async () => {
  const link = createFakeLink();
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  const pressed: string[] = [];
  hosts.stores.waiting.chips.set(() => ({ limit: { text: 'Claude limit', press: () => pressed.push('limit') } }));
  const screen = await renderInShell(<SessionHeader target={{ sessionId: 's' }} data={DATA} />, hosts, { width: 120, height: 5 });
  shown.add(screen);
  await screen.click('! Claude limit');
  assert.deepEqual(pressed, ['limit']);
});
