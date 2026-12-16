// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The install prompt (src/common/installers/prompt.ts): what an agent is asked,
// how its answer is read after a run in the background, and the settings.
import { expect, test } from 'vitest';
import {
  DEFAULT_SETTINGS, DEFAULT_TEMPLATE, ENGINES, MAX_TEMPLATE, PLACEHOLDERS, SCOPES, backgroundPrompt, changeSettings, cliName, engineFor, installPrompt, readResult, settingsFrom,
} from '../../../common/installers/prompt';

const TOOL = { url: 'https://github.com/obra/superpowers', description: 'Skills for {{cli}}, $& more.', category: 'Development workflow' };

test('the prompt has the tool, its link, the CLI and where to install it', () => {
  const prompt = installPrompt(TOOL, DEFAULT_SETTINGS, 'codex');
  expect(prompt).toContain('Install superpowers for the coding agent of this session (Codex).');
  expect(prompt).toContain('Link: https://github.com/obra/superpowers');
  expect(prompt).toContain('3. Install it where its docs recommend.');
  expect(prompt).toContain('What it is: Skills for {{cli}}, $& more.');
  expect(prompt.replace(TOOL.description, '')).not.toMatch(/\{\{/);
});

test('each place to install to has its own words', () => {
  const said = SCOPES.map(({ value }) => /3\. (.*)/.exec(installPrompt(TOOL, { ...DEFAULT_SETTINGS, scope: value }, 'claude'))?.[1]);
  expect(said).toEqual([
    'Install it where its docs recommend.',
    'Install it for me, so that every project on this computer can use it.',
    'Install it only in this project, not for the others on this computer.',
  ]);
});

test("the user's own prompt is used in place of the default one", () => {
  const template = 'Get {{name}} ({{category}}) from {{url}}. {{unknown}}';
  expect(installPrompt(TOOL, { ...DEFAULT_SETTINGS, template }, 'claude')).toBe('Get superpowers (Development workflow) from https://github.com/obra/superpowers. {{unknown}}');
});

test('the default prompt uses every placeholder the editor explains, but the category', () => {
  expect(PLACEHOLDERS.map(({ name }) => name).filter(name => !DEFAULT_TEMPLATE.includes(name))).toEqual(['{{category}}']);
});

test('in the background the agent is told that nobody answers, and how to say how it went', () => {
  const prompt = backgroundPrompt(TOOL, DEFAULT_SETTINGS, 'claude');
  expect(prompt.startsWith(installPrompt(TOOL, DEFAULT_SETTINGS, 'claude'))).toBe(true);
  expect(prompt).toMatch(/nobody can answer/i);
  for (const line of ['RESULT: installed', 'RESULT: already installed', 'RESULT: not installed']) expect(prompt).toContain(line);
});

test("the agent's last line says how it went", () => {
  expect(readResult('Put it in ~/.claude.\n\nRESULT: installed')).toEqual({ status: 'installed', summary: 'Put it in ~/.claude.' });
  expect(readResult('It was there.\n**RESULT: Already installed.**\n')).toEqual({ status: 'already', summary: 'It was there.' });
  expect(readResult('It needs sudo.\nResult: not installed')).toEqual({ status: 'failed', summary: 'It needs sudo.' });
});

test('only the last such line counts, and without one the install is not taken as done', () => {
  expect(readResult('RESULT: installed\nThen the check failed.\nRESULT: not installed')).toEqual({ status: 'failed', summary: 'RESULT: installed\nThen the check failed.' });
  expect(readResult('I will end with RESULT: installed when it is done')).toEqual({ status: 'failed', summary: 'I will end with RESULT: installed when it is done' });
  expect(readResult('RESULT: installed')).toEqual({ status: 'installed', summary: '' });
});

test('settings that were never saved, or are broken, are the defaults', () => {
  expect(settingsFrom(undefined)).toEqual({ confirm: true, scope: 'recommended', engine: 'session', timeoutMin: 15, template: null });
  expect(settingsFrom({ confirm: 'no', scope: 'moon', engine: 'gpt', timeoutMin: 1000, template: 'no link', other: 1 })).toEqual(DEFAULT_SETTINGS);
  const mine = { confirm: false, scope: 'user', engine: 'codex', timeoutMin: 30, template: 'Install {{url}}' };
  expect(settingsFrom(mine)).toEqual(mine);
});

test('a change keeps the other settings', () => {
  const now = settingsFrom({ scope: 'project', timeoutMin: 30 });
  expect(changeSettings(now, { confirm: false })).toEqual({ ok: true, settings: { ...now, confirm: false } });
  expect(changeSettings(now, { template: 'Install {{url}}' })).toEqual({ ok: true, settings: { ...now, template: 'Install {{url}}' } });
  expect(changeSettings({ ...now, template: 'Install {{url}}' }, { template: null })).toEqual({ ok: true, settings: now });
  expect(changeSettings(now, { template: DEFAULT_TEMPLATE })).toEqual({ ok: true, settings: now });
});

test('a wrong change is refused with the reason', () => {
  const errorOf = (changes: unknown): string => {
    const result = changeSettings(DEFAULT_SETTINGS, changes);
    return result.ok ? '' : result.error;
  };
  expect(errorOf({ confirm: 1 })).toMatch(/confirm/);
  expect(errorOf({ scope: 'moon' })).toMatch(/scope/);
  expect(errorOf({ engine: 'gpt' })).toMatch(/engine/);
  for (const timeoutMin of [1, 61, 2.5, '15', Number.NaN]) expect(errorOf({ timeoutMin })).toBe('The time limit is a whole number of minutes, from 2 to 60.');
  expect(errorOf({ template: 'Install it' })).toMatch(/\{\{url\}\}/);
  expect(errorOf({ template: 5 })).toMatch(/\{\{url\}\}/);
  expect(errorOf({ template: `{{url}}${'a'.repeat(MAX_TEMPLATE)}` })).toMatch(/longer/);
  expect(errorOf({ other: 1 })).toMatch(/other/);
  for (const wrong of [null, 'confirm', [1]]) expect(errorOf(wrong)).not.toBe('');
});

test('the CLI of a run in the background: the one chosen, else the session\'s', () => {
  expect(engineFor({ ...DEFAULT_SETTINGS, engine: 'opencode' }, 'codex')).toBe('opencode');
  expect(engineFor(DEFAULT_SETTINGS, 'codex')).toBe('codex');
  expect(engineFor(DEFAULT_SETTINGS, 'other')).toBe('claude');
  expect([cliName('opencode'), cliName('other')]).toEqual(['OpenCode', 'other']);
  expect(ENGINES.map(({ value }) => value)).toEqual(['session', 'claude', 'codex', 'opencode']);
});
