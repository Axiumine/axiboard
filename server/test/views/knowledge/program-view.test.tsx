// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of codebase-memory-mcp: the program and its own settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { binary, select, show, type Answers } from './screen';

const config = { values: { auto_index: 'true', index_max_files: '50' }, keys: { auto_index: 'bool', index_max_files: 'limit' } };
const programs = [{ path: '/opt/demo/cbm', version: '1.0.0', source: 'agents', ok: true, inUse: true }];

const page = (over: Answers = {}, found: object | null = binary.found) =>
  show(
    'knowledge.program',
    {},
    {
      'get-knowledge-binary': { binary: { ...binary, found } },
      'get-knowledge-config': config,
      'set-knowledge-config': {},
      'list-knowledge-programs': { programs },
      'use-knowledge-program': {},
      'knowledge-restart': {},
      'knowledge-download-binary': {},
      'knowledge-install-agents': { output: 'would add a \u001b[32mserver' },
      ...over,
    },
  );

test('choose the program, start it again, set it up for the agents', async () => {
  const screen = await page();
  await screen.press('return');
  await select(screen, 'Choose the program');
  await screen.press('return', 'escape', 'return', 'return');
  assert.deepEqual(screen.link.callsOf('use-knowledge-program'), [['/opt/demo/cbm']]);
  await select(screen, 'Restart');
  await screen.press('return');
  assert.equal(screen.link.callsOf('knowledge-restart').length, 1);
  await select(screen, 'Set up for your agents');
  await screen.press('return', 'n', 'return');
  assert.match(await screen.frame(), /would add a server/);
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('knowledge-install-agents'), [[{ dryRun: true }], [{ dryRun: true }], [{ dryRun: false }]]);
  await screen.destroy();
});

test('the default program again, and a computer with none to choose: its path is written', async () => {
  const screen = await page({ 'list-knowledge-programs': { programs: [] } }, { ...binary.found, source: 'settings' });
  await select(screen, 'Use the default');
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('use-knowledge-program'), [['']]);
  screen.link.answer('set-knowledge-global', { ok: true });
  await screen.press('up', 'return', 'escape', 'return');
  await screen.type('/opt/other/cbm');
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('set-knowledge-global'), [[{ binaryPath: '/opt/other/cbm' }]]);
  screen.link.answer('set-knowledge-global', { error: 'The program path must be absolute' });
  await screen.press('return');
  await screen.type('/x');
  await screen.press('return');
  assert.match(await screen.frame(), /must be absolute/);
  await screen.destroy();
});

test('without a program it is downloaded, and no setting is asked', async () => {
  const screen = await page({}, null);
  await select(screen, 'Download and install');
  await screen.press('return');
  assert.equal(screen.link.callsOf('knowledge-download-binary').length, 1);
  assert.equal(screen.link.callsOf('get-knowledge-config').length, 0);
  await screen.destroy();
});

test('a setting of CBM: a switch flips, a count is typed', async () => {
  const screen = await page();
  await screen.press('end', 'return', 'return', 'return', 'escape', 'up', 'return');
  assert.deepEqual(screen.link.callsOf('set-knowledge-config'), [['auto_index', 'false']]);
  assert.match(await screen.frame(), /Saved/);
  await screen.destroy();
});

test('a setting with choices is picked, and a refused one says why', async () => {
  const chips = { values: { auto_index: 'a' }, keys: { auto_index: ['a', 'b'] } };
  const screen = await page({ 'get-knowledge-config': chips, 'set-knowledge-config': { error: 'not that one' } });
  await screen.press('end', 'return', 'down', 'return');
  assert.match(await screen.frame(), /not that one/);
  assert.deepEqual(screen.link.callsOf('set-knowledge-config'), [['auto_index', 'b']]);
  await screen.destroy();
});

test('settings that cannot be read say why, and an action that fails too', async () => {
  const screen = await page({ 'get-knowledge-config': { error: 'locked' }, 'knowledge-restart': { error: 'not running' } });
  assert.match(await screen.frame(), /locked/);
  await select(screen, 'Restart');
  await screen.press('return');
  assert.match(await screen.frame(), /not running/);
  await screen.destroy();
});

const lensConfig = (on: string) => ({ values: { ui_enabled: on }, keys: { ui_enabled: 'bool', ui_port: 'port' } });

test('the Lens is turned on after a yes and its port is written; turning it off asks nothing', async () => {
  const screen = await page({ 'get-knowledge-config': lensConfig('false') });
  await select(screen, 'Lens: Off');
  await screen.press('return', 'escape');
  assert.equal(screen.link.callsOf('set-knowledge-config').length, 0);
  await screen.press('return', 'y', 'return');
  assert.deepEqual(screen.link.callsOf('set-knowledge-config'), [['ui_enabled', 'true']]);
  await select(screen, 'Port: 9749');
  await screen.press('return', 'backspace', 'backspace', 'backspace', 'backspace');
  await screen.type('9000');
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('set-knowledge-config').at(-1), ['ui_port', '9000']);
  assert.match(await screen.frame(), /Saved/);
  await screen.destroy();
  const on = await page({ 'get-knowledge-config': lensConfig('true') });
  await select(on, 'Lens: On');
  await on.press('return');
  assert.deepEqual(on.link.callsOf('set-knowledge-config'), [['ui_enabled', 'false']]);
  await on.destroy();
});

test('a Lens that cannot be turned on says why', async () => {
  const screen = await page({ 'get-knowledge-config': lensConfig('false'), 'set-knowledge-config': { error: 'locked by the system' } });
  await select(screen, 'Lens: Off');
  await screen.press('return', 'y', 'return');
  assert.match(await screen.frame(), /locked by the system/);
  await screen.destroy();
});
