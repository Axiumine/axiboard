// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar, the chart, the lines, the width and the refusals the views of Factory, Overview, Activity and Stats use.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accepted, attempt } from '../../src/ui/attempt';
import { Bar, barText } from '../../src/ui/bar';
import { Chart, columnRows } from '../../src/ui/chart';
import type { Dialogs } from '../../src/ui/contract';
import { StyledLines } from '../../src/ui/styled-lines';
import { draw } from '../support/harness';
import { held } from '../support/work';

test('a bar fills its share, in eighths of a character, and never past its ends', () => {
  assert.equal(barText(0, 4), '░░░░');
  assert.equal(barText(0.5, 4), '██░░');
  assert.equal(barText(2, 4), '████');
  assert.equal(barText(-1, 2), '░░');
  assert.equal(barText(Number.NaN, 2), '░░');
  assert.equal(barText(0.3, 4), '█▎░░');
});

test('a chart has a column for each value, the tallest as high as asked', () => {
  assert.deepEqual(columnRows([0, 1, 2], 2, 1), ['    █', '  █ █']);
  assert.deepEqual(columnRows([0, 0], 1), ['     ']);
  assert.equal(columnRows([1, 1000], 3, 1)[2], '▁ █');
});

test('the parts are drawn with their words', async () => {
  const screen = await draw(
    <box flexDirection="column">
      <Bar share={0.5} width={4} text="50%" />
      <Bar share={1} width={2} text="full" tone="danger" />
      <Chart values={[1, 2]} height={2} caption="Two days" />
      <Chart values={[1]} height={1} caption="One day" tone="ok" />
      <StyledLines lines={[{ text: 'Plain' }, { text: 'Loud', strong: true, tone: 'accent' }, { text: '' }, { text: '', strong: true }]} />
    </box>,
    { width: 30, height: 14 },
  );
  const destroy = held(screen.destroy);
  const frame = await screen.frame();
  for (const words of ['██░░ 50%', '██ full', 'Two days', 'One day', 'Plain', 'Loud']) assert.ok(frame.includes(words), words);
  await destroy();
});

test('an answer that refuses is thrown in its own words, and any other comes through', () => {
  assert.deepEqual(accepted({ ok: true }), { ok: true });
  assert.deepEqual(accepted([1]), [1]);
  assert.throws(() => accepted({ error: 'No such project' }), /No such project/);
  assert.throws(() => accepted({ ok: false }, 'Not done.'), /Not done\./);
  assert.throws(() => accepted(null), /That did not work\./);
  assert.throws(() => accepted(undefined, 'Nothing came.'), /Nothing came\./);
});

test('a change that fails is told to the user', async () => {
  const told: string[] = [];
  const dialogs: Dialogs = {
    confirm: () => Promise.resolve(false),
    prompt: () => Promise.resolve(null),
    pick: () => Promise.resolve(null),
    notice: (text, kind) => {
      told.push(`${kind}: ${text}`);
    },
  };
  assert.equal(await attempt(dialogs, () => Promise.resolve()), true);
  assert.equal(await attempt(dialogs, () => Promise.reject(new Error('Refused'))), false);
  assert.deepEqual(told, ['error: Refused']);
});
