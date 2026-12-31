// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A notification about an agent's page (src/main/notification-center.ts): it keeps the page and a click goes there.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { NotificationCenter, NotificationStore } = require(paths.file('notification-center'));

function harness({ db = memoryDatabase(), openAgent = true, clock = () => 1000 } = {}) {
  const opened = [];
  const centre = new NotificationCenter({
    store: new NotificationStore(db),
    emit: () => {},
    settings: () => ({ notifyAgents: true, agentTextComputer: true, agentTextPhone: true }),
    about: () => ({ session: 'Work', project: 'Shop' }),
    isSeen: () => true,
    show: () => {},
    close: () => {},
    alerts: { standing: () => [], read: () => {} },
    openSession: (id) => opened.push(['session', id]) > 0,
    openSetup: (id) => opened.push(['setup', id]),
    ...(openAgent ? { openAgent: (target) => opened.push(['agent', target]) } : {}),
    ...(clock ? { now: clock } : {}),
  });
  const send = (more) => centre.send('s1', { kind: 'agent', title: 'T', body: 'B', ...more }).id;
  return { centre, opened, send };
}

test('a notification of an agent keeps its page, and a click opens it and not the session', () => {
  const { centre, opened, send } = harness();
  const id = send({ agent: 'a1/memory', setup: 'x' });
  assert.equal(centre.page('unread').items[0].agent, 'a1/memory');
  assert.deepEqual(centre.open(id), { opened: true });
  assert.deepEqual(opened, [['agent', 'a1/memory']]);
  assert.equal(centre.page('read').items.length, 1);
});

test('it is dated by the computer’s clock when no other is given', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5000 });
  const { centre, send } = harness({ clock: null });
  send({ agent: 'a1/memory' });
  assert.equal(centre.page('unread').items[0].lastAt, 5000);
});

test('one about no agent has none, and a click goes to its session', () => {
  const { centre, opened, send } = harness();
  const id = send({});
  assert.ok(!('agent' in centre.page('unread').items[0]));
  centre.open(id);
  assert.deepEqual(opened, [['session', 's1']]);
});

test('where no window can show agents, a click still reads it and opens nothing else', () => {
  const { centre, opened, send } = harness({ openAgent: false });
  assert.deepEqual(centre.open(send({ agent: 'a1/skills' })), { opened: true });
  assert.deepEqual(opened, []);
});

test('a database made before agents gets the column, and what was there stays', () => {
  const db = memoryDatabase();
  db.exec(`CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, sessionId TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
    body TEXT NOT NULL, session TEXT NOT NULL, project TEXT, diffId TEXT, count INTEGER NOT NULL DEFAULT 1, box TEXT NOT NULL DEFAULT 'unread',
    createdAt INTEGER NOT NULL, lastAt INTEGER NOT NULL, movedAt INTEGER NOT NULL);
    INSERT INTO notifications (sessionId, kind, title, body, session, createdAt, lastAt, movedAt) VALUES ('old', 'agent', 'Old', '', 'S', 1, 1, 1)`);
  const { centre, send } = harness({ db });
  send({ agent: 'a1/memory' });
  assert.deepEqual(
    centre.page('unread').items.map((item) => [item.title, item.agent]),
    [
      ['T', 'a1/memory'],
      ['Old', undefined],
    ],
  );
});
