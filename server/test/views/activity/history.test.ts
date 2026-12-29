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
import { overview } from '../../support/activity-data';
import { show } from '../../support/work';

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

test('h writes the history piece by piece into the file asked for', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-history-'));
  const view = await show(VIEWS, { projectId: 'p1' }, ANSWERS);
  await view.press('h');
  await view.answer(null);
  assert.equal(view.link.callsOf('prepare-history-download').length, 0);
  await view.press('h');
  await view.answer('all');
  const file = path.join(folder, 'history.md');
  await view.answer(file);
  // The pieces are read and the file written before it is there to read.
  await view.run(() => delay(100));
  assert.equal(fs.readFileSync(file, 'utf8'), CONTENT);
  assert.equal(view.link.callsOf('discard-download').length, 1);
  await view.press('h');
  await view.answer('summary');
  await view.answer('  ');
  assert.equal(view.link.callsOf('discard-download').length, 2);
  view.link.answer('read-download-chunk', {});
  await view.press('h');
  await view.answer('all');
  await view.answer(path.join(folder, 'other.md'));
  assert.equal(view.noticed(), 'The history could not be read.');
  view.link.answer('prepare-history-download', { ok: false, error: 'Nothing to write' });
  await view.press('h');
  await view.answer('all');
  assert.equal(view.noticed(), 'Nothing to write');
  await view.destroy();
  fs.rmSync(folder, { recursive: true, force: true });
});

test('over all time the history takes no start date', async () => {
  const view = await show(VIEWS, { projectId: 'p1', focusOn: { period: 'all' } }, ANSWERS);
  await view.press('h');
  await view.answer('legend');
  const [, asked] = view.link.callsOf('prepare-history-download')[0] ?? [];
  assert.deepEqual(asked, { sections: ['legend'] });
  await view.answer(null);
  await view.destroy();
});
