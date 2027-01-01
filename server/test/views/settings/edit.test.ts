// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cliChoices } from '@axiboard/shared/cli-choices';
import { KEPT_ON, fieldsFor, type CommitResult } from '@axiboard/shared/settings-fields';
import { OTHER_NAME, editRow } from '../../../src/views/settings/edit';
import { catalogRows, kindOf, type SettingRow } from '../../../src/views/settings/rows';
import type { CatalogTab } from '../../../src/views/settings/sections';
import { answering, infoWith } from './fixtures';

const clis = cliChoices(
  [{ id: 'codex', enabled: true }],
  [
    { slug: 'gpt-a', efforts: ['low', 'high'], visible: true },
    { slug: 'gpt-b', efforts: ['low'], visible: true },
  ],
);

/** The row the view would show, or for a setting the terminal leaves out (the accent) the row it would be. */
function rowFor(tab: CatalogTab, id: string, info: ReturnType<typeof infoWith>): SettingRow {
  const shown = catalogRows(tab, info).find((one) => one.id === id);
  if (shown) return shown;
  const field = fieldsFor(tab)
    .flatMap((section) => section.fields)
    .find((one) => one.key === id);
  assert.ok(field, id);
  return { id, tab, section: field.section, title: field.label, help: '', value: '', kind: kindOf(field), field };
}

/** Edits the row `id` with the dialogs answering `replies`; `saved` is what was sent. */
interface Given {
  readonly values?: Record<string, unknown>;
  /** How the save goes. */
  readonly result?: CommitResult;
}

async function edit(tab: CatalogTab, id: string, replies: (string | null)[], { values = {}, result = { saved: true, error: null } }: Given = {}) {
  const info = infoWith(values);
  const row = rowFor(tab, id, info);
  const { dialogs, shown, notices } = answering(...replies);
  const saved: unknown[][] = [];
  const note = await editRow(row, {
    dialogs,
    info,
    clis,
    save: (field, raw) => {
      saved.push([field.key, raw]);
      return Promise.resolve(result);
    },
  });
  return { note, saved, shown, notices };
}

test('a switch turns, and the note says it was saved', async () => {
  const { note, saved } = await edit('agents', 'chrome', []);
  assert.deepEqual([note, saved], [{ saved: true }, [['chrome', true]]]);
});

test('a CLI is switched off or on, and the last one on stays', async () => {
  assert.deepEqual((await edit('agents', 'harness:codex', [])).saved, [['disabledHarnesses', ['codex']]]);
  assert.deepEqual((await edit('agents', 'harness:codex', [], { values: { disabledHarnesses: ['codex'] } })).saved, [['disabledHarnesses', []]]);
  const kept = await edit('agents', 'harness:claude', [], { values: { disabledHarnesses: ['codex'] } });
  assert.deepEqual([kept.note, kept.saved, kept.notices], [null, [], [KEPT_ON]]);
});

test('a choice and a colour are picked, a colour from elsewhere among them', async () => {
  const choice = await edit('agents', 'permissionMode', ['plan']);
  assert.deepEqual([choice.saved, choice.shown[0]?.initial], [[['permissionMode', 'plan']], '']);
  const preset = await edit('application', 'accentColor', ['#5b9dff']);
  assert.deepEqual([preset.saved, preset.shown[0]?.choices?.length], [[['accentColor', '#5b9dff']], 10]);
  const custom = await edit('application', 'accentColor', [null], { values: { accentColor: '#010203' } });
  assert.deepEqual([custom.note, custom.saved, custom.shown[0]?.choices?.at(-2)?.title], [null, [], 'Custom #010203']);
  const written = await edit('application', 'accentColor', ['any', '#112233']);
  assert.deepEqual([written.saved, written.shown[1]?.initial], [[['accentColor', '#112233']], '#8088ff']);
});

test('a text is asked, the guard rules on several lines', async () => {
  const name = await edit('agents', 'worktreeName', ['feature']);
  assert.deepEqual([name.saved, name.shown[0]?.multiline], [[['worktreeName', 'feature']], false]);
  assert.equal((await edit('agents', 'agentSessionsForbid', [null])).shown[0]?.multiline, true);
});

test('a model is picked from the list or written, and an effort it does not take goes', async () => {
  const values = { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high' };
  const picked = await edit('agents', 'workSessionsModel', ['gpt-b'], { values });
  assert.deepEqual(picked.saved, [
    ['workSessionsModel', 'gpt-b'],
    ['workSessionsEffort', ''],
  ]);
  const written = await edit('agents', 'workSessionsModel', [OTHER_NAME, 'gpt-c'], { values });
  assert.deepEqual(written.saved, [['workSessionsModel', 'gpt-c']]);
});

test('what was not saved says why, and nothing else follows', async () => {
  const values = { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high' };
  const { note, saved } = await edit('agents', 'workSessionsModel', ['gpt-b'], { values, result: { saved: false, error: 'No.' } });
  assert.deepEqual([note, saved.length], [{ error: 'No.' }, 1]);
});

test('the IDE settings say what keeps them as they were, once saved', async () => {
  const emulation = await edit('application', 'mcpEmulation', []);
  assert.deepEqual(emulation.notices, ['IDE Emulation setting changed. New sessions will use the updated setting — running sessions are not affected.']);
  const port = await edit('application', 'ideBasePort', ['5000']);
  assert.deepEqual(port.notices, ['IDE port changed. New sessions start from it — running sessions keep their port.']);
  const refused = await edit('application', 'ideBasePort', ['1'], { result: { saved: false, error: 'Too low.' } });
  assert.deepEqual(refused.notices, []);
});

test('a row that is only shown, or a CLI row without its CLI, does nothing', async () => {
  assert.equal((await edit('application', 'templates', [])).note, null);
  const info = infoWith();
  const harness = catalogRows('agents', info).find(({ id }) => id === 'harness:codex') ?? assert.fail('harness:codex');
  assert.equal(await editRow({ ...harness, harness: '' }, { dialogs: answering().dialogs, info, clis, save: () => assert.fail() }), null);
});
