// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panels of the settings drawer (SettingsPanels.tsx) drawn as static markup, with no tab around them: the controls
// show what they are given and do nothing when changed or pressed; a control drawn again is put back to what the draw says.
// Run: npx vitest run src/renderer/views/git-graph/settings/settings-panels.coverage.test.tsx
import { fireEvent, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { GlobalPreferences, NumberControl, RepositorySettings, SelectControl, SettingsHeader, TextControl, TextareaControl } from './SettingsPanels';
import { first } from '../../../../../testing/must';
import { firstOf } from '../../../../../testing/git-graph/kit';
import { stateWith } from '../../../../../testing/git-graph/state-with';
import { GgDrawContext } from '../root';

afterEach(() => {
  document.body.replaceChildren();
});

const icon = (name: string, size: number): string => `<i data-name="${name}" data-size="${size}"></i>`;
const input = (container: HTMLElement, id: string): HTMLInputElement => firstOf(container, `#${id}`, HTMLInputElement);
const select = (container: HTMLElement, id: string): HTMLSelectElement => firstOf(container, `#${id}`, HTMLSelectElement);

test('the header and the tabs are drawn, and pressing them with no tab around does nothing', () => {
  const { container } = render(<SettingsHeader title="Repository Settings" tab="global" />);
  expect(container.querySelector('.gg-settings-header')?.textContent).toContain('Repository Settings');
  expect(container.querySelector('.gg-settings-tab.active')?.getAttribute('data-tab')).toBe('global');
  fireEvent.click(first(container, '#gg-settings-close'));
  for (const tab of container.querySelectorAll('.gg-settings-tab')) fireEvent.click(tab);
  expect(container.querySelector('.gg-settings-tab.active')?.getAttribute('data-tab')).toBe('global');
});

test('under a tab but given no handlers, the drawer is drawn and pressing it does nothing', () => {
  const ctx = { project: { id: 'p' }, state: stateWith({}), body: document.body, draw: 1 };
  const { container } = render(
    <GgDrawContext.Provider value={ctx}>
      <SettingsHeader title="Repository Settings" tab="global" />
      <RepositorySettings config={{}} remotes={[]} placeholder="shop" icon={icon} />
      <GlobalPreferences prefs={{}} advancedJson="{}" />
    </GgDrawContext.Provider>,
  );
  for (const button of container.querySelectorAll('button')) fireEvent.click(button);
  expect(container.querySelector('.gg-settings-tab.active')?.getAttribute('data-tab')).toBe('global');
});

const CONFIG = {
  customDisplayName: 'Shop',
  perRemoteVisibility: { fork: false },
  issueLinking: { regex: 'X-(\\d+)', url: 'https://x/$1' },
  pullRequestProvider: { kind: 'github' },
  onLoadShowSpecificBranches: ['dev', 'main'],
  fetchAvatars: false,
  showStashes: false,
  includeCommitsMentionedByReflogs: true,
  commitsOrder: 'topo',
};

test('the repository settings show the config, and every control does nothing when changed or pressed with no tab around', () => {
  const remotes = [{ name: 'origin', url: 'https://x/o.git' }, { name: 'fork' }];
  const { container } = render(<RepositorySettings config={CONFIG} remotes={remotes} placeholder="shop" icon={icon} />);
  expect(input(container, 'gg-setting-display-name').value).toBe('Shop');
  expect(input(container, 'gg-setting-display-name').placeholder).toBe('shop');
  expect(container.querySelectorAll('.gg-remote-row')).toHaveLength(2);
  expect(firstOf(container, '.gg-remote-visible[data-remote="fork"]', HTMLInputElement).checked).toBe(false);
  expect(container.querySelector('.gg-remote-row[data-remote="fork"] .gg-remote-url')?.textContent).toBe('');
  expect(container.querySelector('.gg-remote-fetch i')?.getAttribute('data-name')).toBe('fetch');
  expect(container.textContent).toContain('X-(\\d+)');
  expect(container.textContent).toContain('Provider: github');
  expect(input(container, 'gg-setting-onload-specific').value).toBe('dev, main');
  expect(select(container, 'gg-setting-fetch-avatars').value).toBe('off');
  expect(select(container, 'gg-setting-order').value).toBe('topo');
  expect(input(container, 'gg-setting-show-stashes').checked).toBe(false);
  expect(input(container, 'gg-setting-reflogs').checked).toBe(true);
  for (const control of container.querySelectorAll('input, select')) fireEvent.change(control);
  for (const button of container.querySelectorAll('button')) fireEvent.click(button);
  expect(input(container, 'gg-setting-display-name').value).toBe('Shop');
});

test('with nothing configured the repository settings say so, and the fetch of avatars is inherited or on', () => {
  const bare = render(<RepositorySettings config={{}} remotes={[]} placeholder="shop" icon={icon} />);
  expect(bare.container.querySelector('.gg-empty-row')?.textContent).toBe('No remotes configured.');
  expect(bare.container.textContent).toContain('Not configured.');
  expect(select(bare.container, 'gg-setting-fetch-avatars').value).toBe('');
  expect(select(bare.container, 'gg-setting-order').value).toBe('date');
  bare.unmount();
  const on = render(<RepositorySettings config={{ fetchAvatars: true }} remotes={[]} placeholder="shop" icon={icon} />);
  expect(select(on.container, 'gg-setting-fetch-avatars').value).toBe('on');
});

const PREFS = {
  dateFormat: 'iso',
  graphColours: ['#111', '#222'],
  columnVisibility: { date: false, author: true, commit: false },
  commitDetailsView: { location: 'docked', autoCenter: false },
  initialLoad: 500,
  loadMore: 25,
  fetchAvatars: true,
};

test('the global preferences show the preferences, and every control does nothing with no tab around', () => {
  const { container } = render(<GlobalPreferences prefs={PREFS} advancedJson={'{\n  "a": 1\n}'} />);
  expect(select(container, 'gg-pref-date-format').value).toBe('iso');
  expect(firstOf(container, '#gg-pref-colours', HTMLTextAreaElement).value).toBe('#111\n#222');
  expect(input(container, 'gg-pref-col-date').checked).toBe(false);
  expect(input(container, 'gg-pref-col-author').checked).toBe(true);
  expect(input(container, 'gg-pref-auto-center').checked).toBe(false);
  expect(input(container, 'gg-pref-initial-load').value).toBe('500');
  expect(input(container, 'gg-pref-load-more').value).toBe('25');
  expect(input(container, 'gg-pref-fetch-avatars').checked).toBe(true);
  expect(firstOf(container, '#gg-pref-advanced', HTMLTextAreaElement).value).toBe('{\n  "a": 1\n}');
  for (const control of container.querySelectorAll('input, select, textarea')) fireEvent.change(control);
  for (const button of container.querySelectorAll('button')) fireEvent.click(button);
  expect(input(container, 'gg-pref-initial-load').value).toBe('500');
});

test('empty global preferences show the defaults', () => {
  const { container } = render(<GlobalPreferences prefs={{}} advancedJson="{}" />);
  expect(select(container, 'gg-pref-date-format').value).toBe('date-time');
  expect(input(container, 'gg-pref-col-date').checked).toBe(true);
  expect(input(container, 'gg-pref-auto-center').checked).toBe(true);
  expect(input(container, 'gg-pref-initial-load').value).toBe('300');
  expect(input(container, 'gg-pref-load-more').value).toBe('100');
  expect(firstOf(container, '#gg-pref-colours', HTMLTextAreaElement).value).toBe('');
});

test('a select drawn again is put back to what the draw says, and a value no option has shows the first option', () => {
  const options = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ];
  const view = render(<SelectControl id="s" options={options} selected="a" />);
  const select = firstOf(view.container, '#s', HTMLSelectElement);
  select.value = 'b';
  view.rerender(<SelectControl id="s" options={options} selected="a" />);
  expect(select.value).toBe('a');
  view.rerender(<SelectControl id="s" options={options} selected="zzz" />);
  expect(select.value).toBe('a');
  view.rerender(<SelectControl id="s" options={[]} selected="" />);
  expect(select.options).toHaveLength(0);
});

test("a select tells its handler the value the user chose, and the last draw's handler is the one that hears it", () => {
  const heard: string[] = [];
  const options = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ];
  const view = render(<SelectControl id="s" options={options} selected="a" onChange={(value) => heard.push(`first:${value}`)} />);
  view.rerender(<SelectControl id="s" options={options} selected="a" onChange={(value) => heard.push(`second:${value}`)} />);
  const select = firstOf(view.container, '#s', HTMLSelectElement);
  select.value = 'b';
  fireEvent.change(select);
  expect(heard).toEqual(['second:b']);
});

test('the text, number and textarea controls are put back at each draw, and show a missing value as empty', () => {
  const text = render(<TextControl id="t" value={null} />);
  const field = firstOf(text.container, '#t', HTMLInputElement);
  field.value = 'typed';
  text.rerender(<TextControl id="t" value={7} placeholder="p" />);
  expect(field.value).toBe('7');
  const number = render(<NumberControl id="n" value="not a number" />);
  expect(firstOf(number.container, '#n', HTMLInputElement).value).toBe('');
  expect(firstOf(number.container, '#n', HTMLInputElement).min).toBe('0');
  const area = render(<TextareaControl id="a" value={'\nfirst'} />);
  expect(firstOf(area.container, '#a', HTMLTextAreaElement).value).toBe('first');
  const empty = render(<TextareaControl id="e" value={null} />);
  expect(firstOf(empty.container, '#e', HTMLTextAreaElement).value).toBe('');
});
