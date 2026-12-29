// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATE } from '@axiboard/shared/prompt-improver-model';
import type { PromptImproverInfo } from '@axiboard/shared/remote/dto-review';
import * as Data from '../../../src/views/prompt-improver/data';
import { improverRows, templateHelp, templateTrouble } from '../../../src/views/prompt-improver/rows';
import type { Edit } from '../../../src/views/prompt-improver/rows';
import { createFakeLink } from '../../support/fake-link';

const info = (over: Partial<PromptImproverInfo['settings']> = {}): PromptImproverInfo => ({
  settings: { ...DEFAULT_SETTINGS, models: { claude: 'sonnet', codex: '', opencode: '' }, ...over },
  defaultTemplate: DEFAULT_TEMPLATE,
  placeholders: [{ name: '{{prompt}}', description: 'the prompt' }],
  clis: ['claude'],
});

test('the settings are read and saved', async () => {
  const link = createFakeLink({ 'get-prompt-improver-settings': info(), 'set-prompt-improver-settings': { ok: true, settings: DEFAULT_SETTINGS } });
  assert.deepEqual(await Data.readImprover(link), info());
  assert.deepEqual(await Data.saveImprover(link, { enabled: false }), DEFAULT_SETTINGS);
  assert.deepEqual(link.callsOf('set-prompt-improver-settings'), [[{ enabled: false }]]);
});

test('a prompt is improved for its session, an empty one is not sent', async () => {
  const link = createFakeLink({ 'improve-prompt': { ok: true, text: 'Better' } });
  assert.equal((await Data.improvePrompt(link, { sessionId: 's1', text: '  ' })).ok, false);
  assert.equal((await Data.improvePrompt(link, { sessionId: 's1', text: 'fix' })).text, 'Better');
  await Data.improvePrompt(link, { sessionId: 's1', text: 'fix', mode: 'none', runtime: 'codex' });
  assert.deepEqual(link.callsOf('improve-prompt'), [
    ['s1', 'fix', {}],
    ['s1', 'fix', { mode: 'none', runtime: 'codex' }],
  ]);
});

test('a run is stopped, and stopping none says nothing', async () => {
  const link = createFakeLink();
  await Data.cancelImprovement(link, 's1');
  assert.deepEqual(link.callsOf('cancel-prompt-improvement'), [['s1']]);
});

test('offered for a CLI session on an engine that has it', () => {
  const session = { type: 'session', runtime: 'claude' };
  assert.equal(Data.offersImprover(createFakeLink(), session, info()), true);
  assert.equal(Data.offersImprover(createFakeLink(), session, undefined), false);
  assert.equal(Data.offersImprover(createFakeLink({}, { missing: ['improve-prompt'] }), session, info()), false);
});

function editOf(of: PromptImproverInfo, id: string): Edit {
  const found = improverRows(of).find((row) => row.id === id);
  assert.ok(found, id);
  return found.edit;
}

test('the switches and the lists save what they pick', () => {
  assert.deepEqual(editOf(info({ enabled: true }), 'enabled'), { kind: 'toggle', changes: { enabled: false } });
  assert.match(improverRows(info({ confirm: false }))[1]?.title ?? '', /: Off$/);
  const engine = editOf(info({ engine: 'codex' }), 'engine');
  assert.equal(engine.kind === 'pick' && engine.choices.map((c) => c.id).join(), 'session,claude,codex');
  assert.deepEqual(engine.kind === 'pick' && engine.changes('claude'), { engine: 'claude' });
  const context = editOf(info(), 'context');
  assert.deepEqual(context.kind === 'pick' && context.changes('none'), { context: 'none' });
  const odd = info();
  Object.assign(odd.settings, { engine: 'gemini' });
  assert.match(improverRows(odd)[2]?.title ?? '', /gemini$/);
});

test('numbers stay in their range, and what is not a number changes nothing', () => {
  const turns = editOf(info(), 'turns');
  assert.ok(turns.kind === 'number');
  assert.deepEqual([turns.changes('50'), turns.changes(' 3 '), turns.changes(''), turns.changes('2.5')], [{ recentTurns: 20 }, { recentTurns: 3 }, null, null]);
  const timeout = editOf(info(), 'timeout');
  assert.deepEqual(timeout.kind === 'number' && timeout.changes('1'), { timeoutSec: 20 });
});

test('a model for each CLI', () => {
  const model = editOf(info(), 'model:codex');
  assert.deepEqual(model.kind === 'text' && model.changes(' gpt '), { models: { claude: 'sonnet', codex: 'gpt', opencode: '' } });
  const titles = improverRows(info()).map((r) => r.title);
  assert.ok(titles.includes('Model for Claude Code: sonnet'));
  assert.ok(titles.includes("Model for Codex: CLI's default"));
});

test('the improver prompt: the default is stored as none, and Reset shows only for yours', () => {
  const template = editOf(info(), 'template');
  assert.deepEqual(template.kind === 'template' && template.changes(DEFAULT_TEMPLATE), { template: null });
  assert.equal(
    improverRows(info()).some((r) => r.id === 'reset'),
    false,
  );
  const mine = info({ template: 'Mine' });
  assert.deepEqual(editOf(mine, 'reset'), { kind: 'toggle', changes: { template: null } });
  const own = editOf({ ...mine, defaultTemplate: '' }, 'template');
  assert.equal(own.kind === 'template' && own.current, 'Mine');
  assert.equal(templateTrouble(' '), 'The improver prompt is empty. Reset it to the default to start again.');
  assert.match(templateTrouble('x'.repeat(40000)) ?? '', /^Too long/);
  assert.equal(templateTrouble('ok'), null);
  assert.equal(templateHelp(info())[0], '{{prompt}} the prompt');
});
