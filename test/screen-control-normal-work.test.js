// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// How often the user is asked in work that has nothing wrong in it, where the
// system says what is there and the window shows what is done. Each question
// taken alone may be right, and a form with one for each field is still of no
// use: whoever adds a rule sees here what it costs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { knowing, next, sayDoIt, until } = require('../testing/screen-control');

const thing = (role, name = '') => ({ name, role, isPassword: false });
const WAIT = next({ act: 'wait' });
const NEXT = next({ target: 'Avanti' });
/** So many times, each a row further down. */
const rows = (count, answersOf) => Array.from({ length: count }, (_, row) => answersOf(row)).flat();
const write = (row, more = {}) => next({ act: 'type', target: `field ${row}`, text: `value ${row}`, x: 500, y: 200 + 40 * row, ...more });

/** Says yes to each question; what each warned of, and how much was done in the end. */
async function askedIn(answers, is) {
  const world = Object.assign(knowing({ answers }), { thing: is });
  world.onAct = () => {
    world.shows = `after ${world.acts().length}`;
  };
  let end = /** @type {string | null} */ (null);
  void world.run().then((why) => {
    end = why;
  });
  const asked = [];
  for (;;) {
    await until(() => end !== null || world.control.now()?.doing === 'paused');
    if (end !== null) break;
    const { asks, why } = world.control.now();
    assert.equal(why, 'sure');
    asked.push(asks.warns.join());
    sayDoIt(world);
  }
  assert.equal(end, '');
  return { asked, acts: world.acts().length };
}

for (const [work, answers, is, asked, acts] of [
  ['a form with six fields', rows(6, (row) => write(row)), thing('textfield', 'Campo'), [], 12],
  ['six fields without a name', rows(6, (row) => write(row)), thing('textfield'), ['unnamed'], 12],
  ['ten cells', rows(10, (row) => write(row)), thing('cell', 'B'), [], 20],
  ['ten cells without a name', rows(10, (row) => write(row)), thing('cell'), ['unnamed'], 20],
  ['the same value in ten cells', rows(10, (row) => write(row, { target: 'the cell', text: '1' })), thing('cell', 'B'), [], 20],
  ['ten cells, with Enter after each', rows(10, (row) => [write(row), next({ act: 'keys', keys: 'enter', target: 'the cell' })]), thing('cell', 'B'), [], 30],
  ['"Next" three times', rows(3, () => NEXT), thing('button', 'Avanti'), [], 3],
  ['"Next" ten times', rows(10, () => NEXT), thing('button', 'Avanti'), ['again', 'again'], 10],
  ['"Next" ten times, with a wait after each', rows(10, () => [NEXT, WAIT]), thing('button', 'Avanti'), ['again', 'again'], 10],
])
  test(`${work}: ${asked.length || 'no'} question${asked.length === 1 ? '' : 's'}`, async () => {
    assert.deepEqual(await askedIn(answers, is), { asked, acts });
  });
