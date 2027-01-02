// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import type { Workflow } from '@/actions/model';
import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { BadgeSheet } from '../BadgeSheet';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/git/chosen-remotes', () => ({ firstAge: () => ({}) }));
jest.mock('@/components/Sheet', () => jest.requireActual('@/components/testing/sheet'));

const METHOD = 'get-actions-dispatch-form';
const workflow = (more: Partial<Workflow> = {}): Workflow => ({ id: 9, name: 'CI', path: '.github/workflows/ci.yml', file: 'ci.yml', state: 'active', dynamic: false, ...more }) as Workflow;
const onCopy = jest.fn<(markdown: string) => void>();
const onClose = jest.fn<() => void>();
const open = (given = workflow()) => show(<BadgeSheet at={{ projectId: 'p', folder: '/code/widgets', remote: undefined }} workflow={given} repo={{ host: 'github.com', owner: 'acme', repo: 'widgets' }} onCopy={onCopy} onClose={onClose} />);
const PAGE = 'https://github.com/acme/widgets/actions/workflows/ci.yml';

beforeEach(() => {
  newDesktop();
  onCopy.mockClear();
  onClose.mockClear();
  desktop.answers[METHOD] = () => ({ ok: true, events: ['push', 'release'] });
});
afterEach(unmountAll);

it('makes the badge of a branch and an event of the workflow', async () => {
  const sheet = await open();
  expect(textsOf(sheet)).toEqual(expect.arrayContaining(['Default', 'push', 'release', `[![CI](${PAGE}/badge.svg)](${PAGE})`]));
  const field = sheet.container.queryAll((node) => node.type === 'TextInput')[0]!;
  await act(async () => {
    (field.props.onChangeText as (text: string) => void)(' release/2.0 ');
  });
  await pressText(sheet, 'release');
  await pressText(sheet, 'Copy status badge Markdown');
  expect(onClose).toHaveBeenCalled();
  expect(onCopy.mock.calls[0]?.[0]).toMatch(/badge\.svg\?branch=release%2F2\.0&event=release\)/);
});

it('offers the usual events when the workflow does not say, and asks nothing of one that has no file', async () => {
  desktop.answers[METHOD] = () => ({ error: 'No such file' });
  expect(textsOf(await open())).toEqual(expect.arrayContaining(['pull_request', 'workflow_dispatch']));
  await unmountAll();
  const before = asked(METHOD).length;
  expect(textsOf(await open(workflow({ dynamic: true })))).toContain('schedule');
  expect(asked(METHOD)).toHaveLength(before);
});
