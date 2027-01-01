// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notifications in the database (notification-center.ts): one unread line for a
// session's own alerts, which counts, a line for each the agents send, the moves
// between the boxes, and what goes by age.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { NotificationStore, PAGE_SIZE } = require(paths.file('notification-center'));

const DAY = 24 * 60 * 60 * 1000;
const alert = (sessionId, extra = {}) => ({ sessionId, kind: 'finished', title: 'Fix the build', body: 'Finished', session: 'Fix the build', project: 'Shop', at: 1000, ...extra });
const agent = (sessionId, extra = {}) => alert(sessionId, { kind: 'agent', title: 'Tests pass', body: '', ...extra });
const setup = () => new NotificationStore(memoryDatabase());
const ids = (store, box, before) => store.page(box, before).items.map((item) => item.id);

test('a notification as it was added', () => {
  const store = setup();
  const id = store.add(alert('a', { diffId: 'd1' }));
  assert.deepEqual(store.page('unread'), {
    items: [{ id, sessionId: 'a', kind: 'finished', title: 'Fix the build', body: 'Finished', session: 'Fix the build', project: 'Shop', diffId: 'd1', count: 1, box: 'unread', createdAt: 1000, lastAt: 1000 }],
    counts: { unread: 1, read: 0, archived: 0 },
    more: false,
  });
  assert.deepEqual(store.get(id), store.page('unread').items[0]);
  assert.equal(store.get(id + 1), null);
});

test('a notification is kept when another connection writes while it is added', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-notifications-'));
  const file = path.join(dir, 'axiboard.db');
  const db = memoryDatabase(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE indexed (id INTEGER)');
  // The indexing worker's connection. It writes as soon as the store has read, before the store writes.
  const worker = new DatabaseSync(file);
  // Closed before the folder goes, which Windows asks.
  t.after(() => {
    worker.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const refused = [];
  const prepare = db.prepare;
  db.prepare = (sql) => {
    const statement = prepare(sql);
    if (!sql.includes('SELECT id FROM notifications')) return statement;
    const read = statement.get.bind(statement);
    statement.get = (...args) => {
      const row = read(...args);
      try {
        worker.exec('INSERT INTO indexed VALUES (1)');
      } catch (err) {
        refused.push(err.message);
      }
      return row;
    };
    return statement;
  };
  const store = new NotificationStore(db);
  const id = store.add(alert('a'));
  assert.equal(store.get(id).sessionId, 'a');
  assert.deepEqual(refused, ['database is locked'], 'the worker waits for its turn instead');
});

test('one without a project or a change has neither', () => {
  const store = setup();
  const item = store.get(store.add(alert('a', { project: null })));
  assert.equal(item.project, null);
  assert.equal('diffId' in item, false);
});

test("a session's own alerts share one unread line: the last one, counted", () => {
  const store = setup();
  const first = store.add(alert('a'));
  store.add(alert('b', { at: 1500 }));
  const again = store.add(alert('a', { kind: 'attention', body: 'Allow Bash?', title: 'New name', session: 'New name', diffId: 'd2', at: 2000 }));
  assert.equal(again, first);
  const item = store.get(first);
  assert.deepEqual([item.count, item.kind, item.body, item.title, item.diffId, item.createdAt, item.lastAt], [2, 'attention', 'Allow Bash?', 'New name', 'd2', 1000, 2000]);
  assert.deepEqual(
    store.page('unread').items.map((i) => i.sessionId),
    ['a', 'b'],
    'the last raised comes first',
  );
  store.add(alert('a', { at: 3000 }));
  assert.equal('diffId' in store.get(first), false, 'the change of before is not the one of now');
});

test('once read, the next alert is a line of its own that starts from one', () => {
  const store = setup();
  const first = store.add(alert('a'));
  store.move([first], 'unread', 'read', 1100);
  const next = store.add(alert('a', { at: 2000 }));
  assert.notEqual(next, first);
  assert.equal(store.get(next).count, 1);
  assert.deepEqual(store.counts(), { unread: 1, read: 1, archived: 0 });
});

test('what agents send is always a line of its own', () => {
  const store = setup();
  store.add(alert('a'));
  const one = store.add(agent('a', { at: 1100 }));
  const two = store.add(agent('a', { at: 1200 }));
  store.add(alert('a', { at: 1300 }));
  assert.notEqual(one, two);
  assert.equal(store.counts().unread, 3);
  assert.equal(store.get(one).count, 1);
  assert.equal(store.unreadSent('a'), 2);
  assert.equal(store.unreadSent('b'), 0);
});

test('opening a session reads its own alerts, not what its agent sent', () => {
  const store = setup();
  const own = store.add(alert('a'));
  const sent = store.add(agent('a'));
  store.add(alert('b'));
  assert.equal(store.readSession('a', 5000), 1);
  assert.equal(store.get(own).box, 'read');
  assert.equal(store.get(sent).box, 'unread');
  assert.equal(store.readSession('a', 5000), 0, 'nothing left to read');
  assert.deepEqual(store.unreadSessions(), ['b'], 'the sessions with alerts of their own to read');
});

test('a move takes only what is in the box it comes from', () => {
  const store = setup();
  const [one, two] = [store.add(agent('a')), store.add(agent('a'))];
  assert.equal(store.move([one], 'unread', 'read', 10), 1);
  assert.equal(store.move([one, two, 999], 'read', 'archived', 20), 1);
  assert.deepEqual(store.counts(), { unread: 1, read: 0, archived: 1 });
  assert.equal(store.move([], 'unread', 'read', 30), 0);
});

test('all of a box, but not what came after it was read', () => {
  const store = setup();
  store.add(agent('a', { at: 100 }));
  store.add(agent('a', { at: 200 }));
  const late = store.add(agent('a', { at: 300 }));
  assert.equal(store.moveAll('unread', 'read', 200, 400), 2);
  assert.deepEqual(ids(store, 'unread'), [late]);
  assert.equal(store.removeAll('read', 150), 1);
  assert.equal(store.removeAll('read', 400), 1);
  assert.deepEqual(store.counts(), { unread: 1, read: 0, archived: 0 });
});

test('only the notifications named, of the box named, are deleted', () => {
  const store = setup();
  const [kept, gone] = [store.add(agent('a')), store.add(agent('a'))];
  store.move([gone], 'unread', 'read', 10);
  store.move([gone], 'read', 'archived', 20);
  assert.equal(store.remove([kept, gone], 'archived'), 1);
  assert.deepEqual(ids(store, 'unread'), [kept]);
  assert.equal(store.get(gone), null);
});

test('a long box comes a page at a time, also when many came at the same moment', () => {
  const store = setup();
  for (let i = 0; i < PAGE_SIZE + 5; i++) store.add(agent('a', { at: 1000 }));
  const first = store.page('unread');
  assert.equal(first.items.length, PAGE_SIZE);
  assert.equal(first.more, true);
  const last = first.items.at(-1);
  const rest = store.page('unread', { lastAt: last.lastAt, id: last.id });
  assert.equal(rest.items.length, 5);
  assert.equal(rest.more, false);
  assert.equal(new Set([...first.items, ...rest.items].map((i) => i.id)).size, PAGE_SIZE + 5);
});

test('a session whose id changes keeps its notifications, and one unread line', () => {
  const store = setup();
  store.add(alert('old'));
  const sent = store.add(agent('old'));
  store.rekey('old', 'new');
  assert.equal(store.get(sent).sessionId, 'new');
  store.add(alert('new', { at: 2000 }));
  assert.equal(store.counts().unread, 2);
});

test('what is older than the days chosen is archived, then deleted; 0 days keeps it', () => {
  const store = setup();
  const [unread, read, archived] = [store.add(agent('a')), store.add(agent('a')), store.add(agent('a'))];
  store.move([read, archived], 'unread', 'read', DAY);
  store.move([archived], 'read', 'archived', 2 * DAY);
  assert.equal(store.sweep({ archiveDays: 0, deleteDays: 0 }, 400 * DAY), 0);
  assert.equal(store.sweep({ archiveDays: 7, deleteDays: 7 }, 8 * DAY - 1), 0, 'not a moment before');
  assert.equal(store.sweep({ archiveDays: 7, deleteDays: 7 }, 8 * DAY), 1);
  assert.equal(store.get(read).box, 'archived');
  assert.equal(store.sweep({ archiveDays: 7, deleteDays: 7 }, 9 * DAY), 1);
  assert.equal(store.get(archived), null);
  assert.equal(store.get(read).box, 'archived', 'counted from when it was archived');
  assert.equal(store.get(unread).box, 'unread', 'what was not read stays');
});

test('a second store on the same database finds what the first kept', () => {
  const db = memoryDatabase();
  new NotificationStore(db).add(alert('a'));
  assert.equal(new NotificationStore(db).counts().unread, 1);
});

const sent = (target, extra = {}) => ({ sessionId: '', kind: 'sent', title: 'From Phone', body: 'Hi', session: 'From Phone', project: null, target, shareId: 's1', at: 1000, ...extra });

test('what was sent to a device is in its boxes alone', () => {
  const store = setup();
  const shared = store.add(agent('a', { at: 500 }));
  const [here, there] = [store.add(sent('desktop')), store.add(sent('phone'))];
  const [phone, others] = [store.seenBy('phone'), store.seenBy(null)];
  assert.deepEqual([ids(store, 'unread'), ids(phone, 'unread'), ids(others, 'unread')], [[here, shared], [there, shared], [shared]]);
  assert.deepEqual([store.counts().unread, phone.counts().unread, others.counts().unread], [2, 2, 1]);
  assert.deepEqual([store.get(there), others.get(here)], [null, null]);
  assert.deepEqual(store.get(here).files, [], 'a store without files says none');
  const one = { unread: 1, read: 0, archived: 0 };
  assert.deepEqual(store.ownCounts(), { desktop: one, phone: one });
});

test('each device moves and deletes its own, and what all of them show', () => {
  const store = setup();
  const shared = store.add(agent('a', { at: 500 }));
  const [here, there] = [store.add(sent('desktop')), store.add(sent('phone'))];
  const phone = store.seenBy('phone');
  assert.equal(phone.move([shared, here, there], 'unread', 'read', 2000), 2);
  assert.deepEqual(
    [store.counts(), phone.counts()],
    [
      { unread: 1, read: 1, archived: 0 },
      { unread: 0, read: 2, archived: 0 },
    ],
  );
  assert.equal(phone.remove([here, there], 'read'), 1);
  assert.equal(store.seenBy(null).moveAll('unread', 'read', 9000, 2000), 0, "it is the computer's");
  assert.equal(store.seenBy(null).removeAll('unread', 9000), 0);
  assert.equal(store.moveAll('unread', 'read', 9000, 2000), 1);
  assert.equal(store.removeAll('read', 9000), 2);
});

test('a database from before Send gets its columns, once', () => {
  const db = memoryDatabase();
  const before = new NotificationStore(db);
  before.add(agent('a'));
  db.exec('ALTER TABLE notifications DROP COLUMN target; ALTER TABLE notifications DROP COLUMN shareId;');
  const store = new NotificationStore(db);
  assert.equal(store.counts().unread, 1);
  store.add(sent('phone'));
  assert.equal(new NotificationStore(db).seenBy('phone').counts().unread, 2);
});
