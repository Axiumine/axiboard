// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';

import { askEdit } from '@/overview/edit/open-edits';
import { computer } from '@/overview/testing/fake-connection';
import { NOW } from '@/overview/testing/overview';
import { projectOf } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import { ProjectActions } from '../ProjectActions';

// Edit overview in the menu of a project, from its page and from the lists.

jest.mock('@/overview/edit/open-edits', () => ({ ...jest.requireActual<typeof import('@/overview/edit/open-edits')>('@/overview/edit/open-edits'), askEdit: jest.fn() }));

let screen: ReturnType<typeof newScreen>;
const draw = (onOverview?: () => void) =>
  screen.draw(
    <QueryClientProvider client={queryClient}>
      <ProjectActions project={projectOf()} now={NOW} onClose={() => {}} {...(onOverview && { onOverview })} />
    </QueryClientProvider>,
  );
const choose = async () => {
  await screen.tap('Edit overview');
  await screen.pass(1000);
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  computer.reset();
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  await act(async () => {
    queryClient.clear();
  });
  jest.useRealTimers();
});

it('is there with a computer that saves an Overview, and shows it to be edited', async () => {
  await draw();
  expect(screen.has('Edit overview')).toBe(false);
  await act(async () => {
    computer.offers('save-overview-layout');
  });

  const onOverview = jest.fn();
  await draw(onOverview);
  await choose();
  expect(askEdit).toHaveBeenCalledWith('p');
  expect(onOverview).toHaveBeenCalledTimes(1);
  expect(router.push).not.toHaveBeenCalled();

  await draw();
  await choose();
  expect(askEdit).toHaveBeenCalledTimes(2);
  expect(router.push).toHaveBeenCalledWith({ pathname: '/project/[id]', params: { id: 'p', tab: 'overview' } });
});
