// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { ForgeFilters, type ForgeFilter, type ForgeSearch } from '../ForgeFilters';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual('@/components/testing/sheet'));

const METHOD = 'get-gitlab-issue-candidates';
const source = { service: 'gitlab-issue', ref: { projectId: 'p', folder: '/code/widgets', remote: undefined } } as const;
const changed = jest.fn<(value: string[]) => void>();
const filter = (more: Partial<ForgeFilter> = {}): ForgeFilter => ({
  key: 'assignee',
  label: 'Assignees',
  isOn: false,
  choices: [
    { value: '', label: 'Any assignee' },
    { value: 'None', label: 'Nobody' },
  ],
  from: { source, kind: 'users' },
  value: [],
  onChange: changed,
  ...more,
});

beforeEach(() => {
  newDesktop();
  changed.mockClear();
  desktop.answers[METHOD] = ([, , { kind }]) => ({
    ok: true,
    items:
      kind === 'labels'
        ? [
            { id: '1', name: 'bug', color: '#ff0000' },
            { id: '2', name: 'docs', color: '' },
          ]
        : [
            { id: '1', login: 'ann' },
            { id: '2', login: 'bob' },
          ],
  });
});
afterEach(unmountAll);

type Shown = Awaited<ReturnType<typeof show>>;
const checked = (shown: Shown) => shown.container.queryAll((node) => (node.props.accessibilityState as { checked?: boolean } | undefined)?.checked === true).map((node) => node.queryAll((inner) => inner.type === 'Text')[0]?.children.join(''));
async function openFilter(given: ForgeFilter): Promise<Shown> {
  const shown = await show(<ForgeFilters filters={[given]} />);
  await pressText(shown, given.label);
  await settle();
  return shown;
}

it('gives the choices that are always there, then those of the repository, and takes one', async () => {
  const shown = await openFilter(filter());
  expect(textsOf(shown)).toEqual(['Assignees', 'Sheet: Assignees', 'Any assignee', 'Nobody', 'ann', 'bob']);
  expect(checked(shown)).toEqual(['Any assignee']);
  await pressText(shown, 'bob');
  expect(changed).toHaveBeenCalledWith(['bob']);
  expect(textsOf(shown)).toEqual(['Assignees']);
});

it('takes the filter away with the first choice, and keeps in sight one the computer did not give', async () => {
  const shown = await openFilter(filter({ value: ['zoe'], isOn: true }));
  expect(checked(shown)).toEqual(['zoe']);
  await pressText(shown, 'Any assignee');
  expect(changed).toHaveBeenCalledWith([]);
});

it('offers what comes from the labels before them', async () => {
  desktop.answers[METHOD] = () => ({ ok: true, items: [{ id: '1', name: 'type::bug', color: '' }] });
  const shown = await openFilter(filter({ key: 'label', label: 'Labels', choices: [], from: { source, kind: 'labels' }, isMany: true, moreOf: (labels) => labels.map((label) => `${label}*`) }));
  expect(textsOf(shown)).toEqual(['Labels', 'Sheet: Labels', 'type::bug*', 'type::bug', 'Done']);
});

it('takes several labels together', async () => {
  const shown = await openFilter(filter({ key: 'label', label: 'Labels', choices: [], from: { source, kind: 'labels' }, isMany: true, value: ['bug'] }));
  await pressText(shown, 'docs');
  expect(checked(shown)).toEqual(['bug', 'docs']);
  await pressText(shown, 'bug');
  await pressText(shown, 'Done');
  expect(changed).toHaveBeenCalledWith(['docs']);
});

it('reads nothing for choices that are only its own', async () => {
  const shown = await openFilter(
    filter({
      key: 'sort',
      label: 'Sort',
      choices: [
        { value: 'a', label: 'Newest' },
        { value: 'b', label: 'Oldest' },
      ],
      from: undefined,
      value: ['a'],
    }),
  );
  expect(asked(METHOD)).toEqual([]);
  await pressText(shown, 'Oldest');
  expect(changed).toHaveBeenCalledWith(['b']);
});

it('changes nothing when it is closed', async () => {
  const shown = await openFilter(filter());
  await pressLabel(shown, 'Close the sheet');
  expect(textsOf(shown)).toEqual(['Assignees']);
  expect(changed).not.toHaveBeenCalled();
});

it('says why the choices could not be read', async () => {
  desktop.answers[METHOD] = () => ({ error: 'GitLab is down.' });
  expect(textsOf(await openFilter(filter()))).toEqual(expect.arrayContaining(['GitLab is down.', 'Any assignee']));
});

const search = (more: Partial<ForgeSearch> = {}): ForgeSearch => ({ text: '', placeholder: 'Search issues', onSearch: jest.fn(), ...more });
const field = (shown: Shown) => shown.container.queryAll((node) => node.props.accessibilityLabel === 'Search issues' && typeof node.props.onSubmitEditing === 'function')[0]!;
const type = (shown: Shown, text: string) =>
  act(async () => {
    (field(shown).props.onChangeText as (text: string) => void)(text);
  });

it('searches when the text is sent, and again with none when it is cleared', async () => {
  const given = search();
  const shown = await show(<ForgeFilters search={given} filters={[]} />);
  await type(shown, ' login ');
  expect(given.onSearch).not.toHaveBeenCalled();
  await act(async () => {
    (field(shown).props.onSubmitEditing as () => void)();
  });
  expect(given.onSearch).toHaveBeenCalledWith('login');
  // Nothing was searched yet: clearing what is typed reads nothing.
  await pressLabel(shown, 'Clear search');
  expect(given.onSearch).toHaveBeenCalledTimes(1);
  const on = search({ text: 'login' });
  const again = await show(<ForgeFilters search={on} filters={[]} />);
  await pressLabel(again, 'Clear search');
  expect(on.onSearch).toHaveBeenCalledWith('');
});

it('clears every filter at once, where there is one', async () => {
  const onClear = jest.fn();
  const shown = await show(<ForgeFilters filters={[filter()]} onClear={onClear} />);
  await pressText(shown, 'Clear filter');
  expect(onClear).toHaveBeenCalled();
  expect(textsOf(await show(<ForgeFilters filters={[filter()]} />))).toEqual(['Assignees']);
});
