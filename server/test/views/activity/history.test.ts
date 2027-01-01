// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The download of the history: which parts, and the file written where the user says.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { VIEWS } from '../../../src/views/activity/index';
import { expandHome } from '../../../src/views/activity/history';
import { overview, SETTINGS } from '../../support/activity-data';
import { show, type Shown } from '../../support/work';

const CONTENT = 'the history\n';

const ANSWERS = {
  'get-activity': overview(),
  'prepare-history-download': { ok: true, download: 'd1', name: 'history.md', size: CONTENT.length },
  'read-download-chunk': (_id: string, offset: number) => ({ base64: Buffer.from(CONTENT.slice(offset, offset + 5)).toString('base64') }),
  'discard-download': () => Promise.reject(new Error('already gone')),
};

test('a path that starts with ~ is in the home folder', () => {
  assert.equal(expandHome('~'), os.homedir());
  assert.equal(expandHome('~/a.md'), path.join(os.homedir(), 'a.md'));
  assert.equal(expandHome('/tmp/a.md'), '/tmp/a.md');
});

const EVERY = ['prd', 'summary', 'signals', 'reviews', 'sessions', 'prompts', 'changes', 'timeline', 'legend'];
/** The choice of the multiple pick that ends it. */
const DONE = '\u0000done';

/** Takes every part ticked, then the period. */
async function ask(view: Shown, period: string): Promise<void> {
  await view.press('h');
  await view.answer(DONE);
  await view.answer(period);
}

const asked = (view: Shown): unknown => view.link.callsOf('prepare-history-download').at(-1)?.[1];

test('h writes the history piece by piece into the file asked for', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-history-'));
  const view = await show(VIEWS, { projectId: 'p1' }, ANSWERS);
  await view.press('h');
  await view.answer(null);
  await view.press('h');
  await view.answer(DONE);
  await view.answer(null);
  assert.equal(view.link.callsOf('prepare-history-download').length, 0);
  await ask(view, 'all');
  assert.deepEqual(asked(view), { sections: EVERY });
  const file = path.join(folder, 'history.md');
  await view.answer(file);
  // The pieces are read and the file written before it is there to read.
  await view.run(() => delay(100));
  assert.equal(fs.readFileSync(file, 'utf8'), CONTENT);
  assert.equal(view.link.callsOf('discard-download').length, 1);
  await ask(view, 'week');
  assert.match(JSON.stringify(asked(view)), /"since":/);
  await view.answer('  ');
  assert.equal(view.link.callsOf('discard-download').length, 2);
  view.link.answer('read-download-chunk', {});
  await ask(view, 'month');
  await view.answer(path.join(folder, 'other.md'));
  assert.equal(view.noticed(), 'The history could not be read.');
  view.link.answer('prepare-history-download', { ok: false, error: 'Nothing to write' });
  await ask(view, 'all');
  assert.equal(view.noticed(), 'Nothing to write');
  await view.destroy();
  fs.rmSync(folder, { recursive: true, force: true });
});

/** From and To, as they are written; a question left ends it. */
async function range(view: Shown, ...days: (string | null)[]): Promise<void> {
  await ask(view, 'range');
  for (const day of days) await view.answer(day);
}

test('the history takes parts and dates of its own', async () => {
  const view = await show(VIEWS, { projectId: 'p1' }, ANSWERS);
  await range(view, '2026-12-01', '2026-12-10');
  assert.deepEqual(asked(view), { sections: EVERY, since: new Date(2026, 11, 1).toISOString(), until: new Date(2026, 11, 11).toISOString() });
  await view.answer(null);
  await range(view, '', '');
  assert.doesNotMatch(JSON.stringify(asked(view)), /since|until/);
  await view.answer(null);
  const before = view.link.callsOf('prepare-history-download').length;
  await range(view, '2026-12-10', '2026-12-01');
  assert.equal(view.noticed(), 'The first day is after the last.');
  await range(view, 'yesterday');
  assert.equal(view.noticed(), 'Write a day as YYYY-MM-DD.');
  await range(view, '2026-13-45');
  await range(view, '2026-02-31');
  assert.equal(view.noticed(), 'Write a day as YYYY-MM-DD.');
  await range(view, null);
  await range(view, '2026-12-01', null);
  assert.equal(view.link.callsOf('prepare-history-download').length, before);
  await view.press('h');
  for (const part of [...EVERY, DONE]) await view.answer(part);
  assert.equal(view.noticed(), 'Tick at least one part of the history.');
  await view.destroy();
});

test('a part that cannot be had is not ticked', async () => {
  const view = await show(VIEWS, { projectId: 'p1' }, { ...ANSWERS, 'get-activity': overview({ settings: { ...SETTINGS, review: false } }) });
  await ask(view, 'all');
  assert.deepEqual(asked(view), { sections: ['prd', 'summary', 'sessions', 'prompts', 'changes', 'timeline', 'legend'] });
  await view.answer(null);
  await view.destroy();
});
