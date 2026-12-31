// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The models and the efforts of each CLI (cli-choices.ts): the one list that
// read_axiboard gives the agents and Settings › CLIs & sessions offers the user.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { cliChoices, withLocalModels, workOptions } = require(srcPaths.file('shared/src/cli-choices'));

const HARNESSES = [
  { id: 'claude', enabled: true },
  { id: 'codex', enabled: true },
  { id: 'opencode', enabled: true },
];
const CODEX = [
  { slug: 'gpt-a', efforts: ['low', 'high', 'persistent'], visible: true },
  { slug: 'gpt-old', efforts: ['low'], visible: false },
  { slug: 'gpt-plain', visible: true },
];
const CLIS = cliChoices(HARNESSES, CODEX);

test('each CLI that is on, with its models and the efforts a session can be started with', () => {
  assert.deepEqual(CLIS, [
    { cli: 'claude', on: true, models: ['fable', 'opus', 'sonnet'], efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
    {
      cli: 'codex',
      on: true,
      models: [
        { model: 'gpt-a', efforts: ['low', 'high'] },
        { model: 'gpt-plain', efforts: [] },
      ],
    },
    { cli: 'opencode', on: true },
  ]);
  assert.deepEqual(cliChoices([{ id: 'claude', enabled: false }], CODEX), [{ cli: 'claude', on: false }]);
});

test('what a provider offers: its models, and the efforts of the chosen one', () => {
  assert.deepEqual(workOptions(CLIS, 'claude', 'opus'), { models: ['fable', 'opus', 'sonnet'], efforts: ['low', 'medium', 'high', 'xhigh', 'max'] });
  assert.deepEqual(workOptions(CLIS, 'codex', 'gpt-a'), { models: ['gpt-a', 'gpt-plain'], efforts: ['low', 'high'] });
});

test('for a model that is not listed, or says none, every effort of the CLI', () => {
  const all = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
  for (const model of ['', 'gpt-of-tomorrow', 'gpt-plain']) assert.deepEqual(workOptions(CLIS, 'codex', model).efforts, all, model);
  assert.deepEqual(workOptions([], 'codex', ''), { models: [], efforts: all }, 'before the list is read');
  assert.deepEqual(workOptions([], 'claude', '').models, []);
});

test('OpenCode has no list here, the local model has the one of Ollama once it is read, and nobody has nothing', () => {
  assert.deepEqual(workOptions(CLIS, 'opencode', 'a/b'), { models: [], efforts: null });
  assert.deepEqual(workOptions(CLIS, 'local', ''), { models: [], efforts: [] });
  const all = withLocalModels(CLIS, ['qwen3.5:4b', 'mine']);
  assert.deepEqual(workOptions(all, 'local', 'mine'), { models: ['qwen3.5:4b', 'mine'], efforts: [] });
  assert.deepEqual([all.slice(0, -1), workOptions(all, '', '')], [CLIS, { models: [], efforts: [] }]);
});
