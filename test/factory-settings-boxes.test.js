// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-settings-boxes.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { defaultFactorySettings } = require(paths.file('shared/src/factory-settings'));
const { draftOf } = require(paths.file('shared/src/factory-settings-draft'));
const { RULE_NUMBERS, RULE_SWITCHES } = require(paths.file('shared/src/factory-rules'));
const { budgetSection, hoursSection, limitSections, ruleSections, ruleSwitches, switchRows } = require(paths.file('shared/src/factory-settings-boxes'));

const draft = (over = {}) => ({ ...draftOf(defaultFactorySettings(), [], []), ...over });
describe('limitSections', () => {
  it('lists the limits in the order of the desktop, each with its label', () => {
    const sections = limitSections(draft());
    assert.deepStrictEqual(
      sections.map((section) => section.label),
      ['Concurrency', 'Highest concurrency', 'Machine room', 'Max rounds', 'Daily jobs', 'Quota pause'],
    );
  });
  it('says what the box holds, the range it takes and whether it takes a fraction', () => {
    const [concurrency, highest, machine] = limitSections(draft());
    assert.partialDeepStrictEqual(concurrency, { hint: 'Jobs that run at once (1-8).', warning: null });
    assert.deepStrictEqual(concurrency?.boxes, [{ key: 'concurrency', label: 'Concurrency', placeholder: '', title: '1 to 8, whole numbers', decimal: false, value: '3' }]);
    assert.strictEqual(highest?.hint, 'The most the Concurrency field accepts (1-32).');
    assert.deepStrictEqual(
      machine?.boxes.map((box) => [box.key, box.label, box.placeholder, box.decimal]),
      [
        ['maxLoadPerCpu', 'Highest load per CPU', 'Load / CPU', true],
        ['minFreeMemoryMb', 'Lowest free memory in MB', 'Free MB', false],
      ],
    );
    assert.strictEqual(machine?.boxes[0]?.title, '0.1 to 4');
  });
  it('follows the highest concurrency the user typed, and the default while it is not a number', () => {
    assert.strictEqual(limitSections(draft({ maxConcurrency: '6' }))[0]?.hint, 'Jobs that run at once (1-6).');
    assert.strictEqual(limitSections(draft({ maxConcurrency: '' }))[0]?.hint, 'Jobs that run at once (1-8).');
  });
  it('warns above three jobs at once', () => {
    assert.strictEqual(limitSections(draft({ concurrency: '3' }))[0]?.warning, null);
    assert.strictEqual(limitSections(draft({ concurrency: '4' }))[0]?.warning, 'More jobs at once use more of your quota and of this computer');
  });
});
describe('the rules of how far the factory goes by itself', () => {
  it('are the rows of the shared table, with what the draft holds of each', () => {
    assert.deepStrictEqual(
      ruleSections(draft()).map(({ key, label }) => [key, label]),
      RULE_NUMBERS.map(({ key, label }) => [key, label]),
    );
    assert.partialDeepStrictEqual(ruleSections(draft())[0]?.box, { key: 'checksWaitMinutes', value: '120', title: '5 to 1440, whole numbers', decimal: false });
    assert.deepStrictEqual(
      ruleSwitches(draft()).map(({ key, value }) => [key, value]),
      RULE_SWITCHES.map(({ key, base }) => [key, base]),
    );
  });
});
describe('switchRows', () => {
  it('lists the quota switch and the view switch with the words of the desktop', () => {
    assert.deepStrictEqual(switchRows(draft({ runWithoutQuota: true, gantt: false })), [
      { key: 'runWithoutQuota', title: 'Quota unreadable', hint: undefined, label: 'Run when the quota cannot be read', value: true },
      { key: 'gantt', title: 'Gantt view', hint: 'A timeline of the stages of each job, beside the board.', label: 'Offer the Gantt view', value: false },
    ]);
  });
});
describe('hoursSection', () => {
  it('shows the two hours only when the factory is not set to any time', () => {
    const any = hoursSection(draft());
    assert.partialDeepStrictEqual(any, { label: 'Hours', switchLabel: 'Any time', any: true, boxes: [] });
    const set = hoursSection(draft({ anyHours: false, hoursFrom: '9', hoursTo: '18' }));
    assert.strictEqual(set.any, false);
    assert.deepStrictEqual(
      set.boxes.map((box) => [box.key, box.label, box.value, box.title]),
      [
        ['hoursFrom', 'From hour', '9', '0 to 23, whole numbers'],
        ['hoursTo', 'To hour', '18', '0 to 23, whole numbers'],
      ],
    );
    assert.strictEqual(set.between, 'to');
  });
});
describe('budgetSection', () => {
  it('has a box for each of the two budgets, with its range in dollars', () => {
    const section = budgetSection(draft());
    assert.strictEqual(section.label, 'Budgets');
    assert.match(section.hint, /Codex has no dollar cap per run/);
    assert.deepStrictEqual(
      section.boxes.map((box) => [box.key, box.label, box.value, box.title, box.decimal]),
      [
        ['judgeUsd', 'Judge budget', '2', 'More than 0, up to 20 dollars', true],
        ['buildUsd', 'Build budget', '10', 'More than 0, up to 100 dollars', true],
      ],
    );
    assert.deepStrictEqual(section.names, ['Judge', 'Build']);
  });
});
