// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell draws of what waits: the block on the side bar, the parts of the status line, the box over the page
// with the keyboard to itself, and the guards of a yes.
import type { ScrollBoxRenderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { useRef, useState } from 'react';
import { AnswerLayer } from '../../src/ui/answer-layer';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewDefinition } from '../../src/ui/contract';
import { useReadToEnd, useSettled } from '../../src/ui/guards';
import { useKeys } from '../../src/ui/hooks';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { Scroll } from '../../src/ui/scroll';
import { Sidebar } from '../../src/ui/sidebar';
import { PLAIN_VIEW } from '../../src/ui/sidebar-marks';
import { rowOfTarget, sidebarRows } from '../../src/ui/sidebar-model';
import { StatusLine } from '../../src/ui/status-line';
import { useBlock, useChip } from '../../src/ui/waiting';
import { createDemoLink } from '../support/demo-data';
import { createFakeLink } from '../support/fake-link';
import { draw } from '../support/harness';
import { createHosts, renderInShell } from '../support/render-view';
import { wait } from '../views/support/pick';

const hosts = () => createHosts(createFakeLink({}), 'alerts.needs', {});

const data: LiveSessions = {
  projects: [],
  folders: [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 's1', projectPath: '/w', name: 'Fix login' }] }],
  live: { s1: { busy: true, attention: false, exited: false, starting: false, quiet: { workingSince: Date.now() - 3_600_000, since: Date.now() - 300_000 } } },
  notices: { ready: new Set(), attention: new Set() },
  confirmations: [{ id: 'c', sessionId: 's1', from: 'x', tool: 't', title: 'q', details: [], askedAt: 0, expiresAt: 0 }],
  loading: false,
  error: null,
  reload: () => undefined,
};

const BLOCK = [{ key: 'needs', title: 'Needs you', detail: '1', indent: 0, target: {} }];

test('the block stands first in the side bar, and in place of the row of the questions', () => {
  assert.deepEqual(
    sidebarRows(data, new Set(), BLOCK).map(({ key }) => key),
    ['app', 'needs', 'others', 'folder:/w', 'session:s1'],
  );
  assert.equal(sidebarRows(data).find(({ key }) => key === 'session:s1')?.detail, 'quiet 5m');
  assert.equal(rowOfTarget({ focusOn: { need: 'web:Queue:e1' } }), 'need:web:Queue:e1');
});

function Blocked({ on }: Readonly<{ on: boolean }>) {
  useBlock(on ? BLOCK : []);
  return null;
}

function Publisher() {
  const [on, setOn] = useState(true);
  useKeys(true, [{ key: 'q', run: () => setOn(false) }]);
  return on ? <Blocked on /> : <text>gone</text>;
}

test('a block is there for as long as who publishes it, and the side bar draws its rows again each minute', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const shell = hosts();
    const screen = await renderInShell(
      <>
        <Publisher />
        <Sidebar data={data} focused={false} current={{}} onOpen={() => undefined} onMenu={() => undefined} width={32} columns={32} view={PLAIN_VIEW} onFold={() => undefined} onOlder={() => undefined} />
      </>,
      shell,
    );
    assert.match(await screen.frame(), /Needs you/);
    await screen.run(() => mock.timers.tick(60_000));
    await screen.press('q');
    assert.doesNotMatch(await screen.frame(), /Needs you/);
    await screen.destroy();
  } finally {
    mock.timers.reset();
  }
});

const SEARCH = 'A session with a long name of its own Web · wants to run';
const ASKS = { key: 'need-asks:x', title: 'Web · wants to run', indent: 4, heading: true, below: true, search: SEARCH, target: { focusOn: { need: 'x' } }, viewId: 'alerts.needs' };
const NEED = { key: 'need:x', title: 'A session with a long name of its own', mark: '!', indent: 2, search: SEARCH, target: ASKS.target, viewId: ASKS.viewId };

const HEAD = { key: 'needs', title: 'Who wants you', indent: 1, heading: true, target: {} };

function Asked() {
  useBlock([HEAD, NEED, ASKS]);
  return null;
}

test('a need has two lines of the side bar, and a left click on the second leads where the first does', async () => {
  const shell = hosts();
  const opened: string[] = [];
  const screen = await renderInShell(
    <>
      <Asked />
      <Sidebar data={data} focused current={{}} onOpen={(row) => opened.push(row.key)} onMenu={() => undefined} width={46} columns={46} view={PLAIN_VIEW} onFold={() => undefined} onOlder={() => undefined} />
    </>,
    shell,
    { width: 46, height: 12 },
  );
  assert.match(await screen.frame(), /! A session with a long name of its own[^\n]*\n\s+Web · wants to run/);
  await screen.press('down', 'return');
  await screen.rightClick('wants to run');
  assert.deepEqual(opened, ['need:x']);
  await screen.click('wants to run');
  assert.deepEqual(opened, ['need:x', 'need-asks:x']);
  // The filter finds a need by its name or by what it asks, and shows both its lines under their heading.
  await screen.press('/');
  await screen.type('wants');
  const found = await screen.frame();
  assert.match(found, /! A session with a long name of its own[^\n]*\n\s+Web · wants to run/);
  assert.match(found, /Who wants you[^\n]*\n[^\n]*! A session/);
  // A heading alone is never what is looked for.
  await screen.press('escape', '/');
  await screen.type('who');
  assert.doesNotMatch(await screen.frame(), /Who wants you|A session/);
  await screen.destroy();
});

function Chipped({ press }: Readonly<{ press: () => void }>) {
  const [on, setOn] = useState(true);
  useKeys(true, [{ key: 'q', run: () => setOn(false) }]);
  useChip('one', on ? '! 2 need you' : null, press);
  return null;
}

test('a part of the status line is there while it has words, and a click does what it says', async () => {
  const shell = hosts();
  const pressed: number[] = [];
  const screen = await renderInShell(
    <>
      <box flexGrow={1} />
      <Chipped press={() => pressed.push(1)} />
      <StatusLine keys={shell.keys} prefixKey="ctrl+]" after={null} area="view" update={null} onMore={() => undefined} />
    </>,
    shell,
  );
  await screen.click('! 2 need you');
  assert.deepEqual(pressed, [1]);
  await screen.press('q');
  assert.deepEqual(shell.stores.waiting.chips.get(), {});
  await screen.destroy();
});

function Boxed({ close }: Readonly<{ close: () => void }>) {
  useKeys(true, [{ key: 'x', run: close }]);
  return <text>the box</text>;
}

test('the box over the page has the keyboard, and stands behind a dialog', async () => {
  const shell = hosts();
  const screen = await renderInShell(<AnswerLayer waiting={shell.stores.waiting} dialogs={shell.dialogs} />, shell);
  await screen.run(() => shell.stores.waiting.box.set(() => (close) => <Boxed close={close} />));
  assert.match(await screen.frame(), /the box/);
  let answered: Promise<boolean> | undefined;
  await screen.run(() => {
    answered = shell.dialogs.dialogs.confirm({ title: 'First', text: 'this' });
  });
  assert.doesNotMatch(await screen.frame(), /the box/);
  await screen.press('n');
  assert.equal(await answered, false);
  assert.match(await screen.frame(), /the box/);
  await screen.press('x');
  assert.doesNotMatch(await screen.frame(), /the box/);
  await screen.destroy();
});

const ran: string[] = [];

function Page() {
  useKeys(true, [{ key: 'x', run: () => ran.push('page') }]);
  return <text>the page</text>;
}

test('behind the box no key of the shell or of a view works', async () => {
  const views: ViewDefinition[] = [{ id: 'overview.all', title: 'Overview', scope: 'app', component: Page }];
  const app = createAppHosts(views);
  const screen = await draw(<App link={createDemoLink()} views={views} hosts={app} quit={() => ran.push('quit')} />, { width: 120, height: 30 });
  await screen.press('tab', 'x');
  assert.deepEqual(ran, ['page']);
  await screen.run(() => app.waiting.box.set(() => (close) => <Boxed close={close} />));
  await screen.press('ctrl+]', 'q');
  assert.doesNotMatch(await screen.frame(), /Quit Axiboard Server/);
  await screen.press('x');
  assert.deepEqual(ran, ['page']);
  assert.doesNotMatch(await screen.frame(), /the box/);
  await screen.destroy();
});

function Guarded() {
  const [layout, setLayout] = useState('a');
  const settled = useSettled(layout, 100);
  const box = useRef<ScrollBoxRenderable>(null);
  const read = useReadToEnd(box, layout);
  useKeys(true, [
    { key: 'b', run: () => setLayout('b') },
    { key: 'a', run: () => setLayout('a') },
  ]);
  return (
    <box flexDirection="column" height={4}>
      <text>{`${layout} ${settled ? 'settled' : 'held'} ${read ? 'read' : 'unread'}`}</text>
      <Scroll focused box={box}>
        <box flexDirection="column" flexShrink={0}>
          {['one', 'two', 'three', 'four', 'five', 'six'].map((line) => (
            <text key={line}>{line}</text>
          ))}
        </box>
      </Scroll>
    </box>
  );
}

/** Nothing of it is on screen yet: it has no box to look at. */
function Unlaid() {
  const box = useRef<ScrollBoxRenderable>(null);
  return <text>{useReadToEnd(box, 'x') ? 'read' : 'unread'}</text>;
}

test('what was never drawn was never read', async () => {
  const screen = await renderInShell(<Unlaid />, hosts());
  await screen.run(() => wait(250));
  assert.match(await screen.frame(), /unread/);
  await screen.destroy();
});

test('a yes waits after a change, also to what was there before, and until the end was seen', async () => {
  const screen = await renderInShell(<Guarded />, hosts());
  assert.match(await screen.frame(), /a held unread/);
  await screen.run(() => wait(250));
  assert.match(await screen.frame(), /a settled unread/);
  await screen.press('end');
  await screen.run(() => wait(250));
  assert.match(await screen.frame(), /a settled read/);
  await screen.press('b');
  assert.match(await screen.frame(), /b held/);
  await screen.press('a');
  assert.match(await screen.frame(), /a held/);
  await screen.destroy();
});
