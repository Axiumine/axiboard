// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How "Create Pull Request" of the Git Graph is set up on a phone, as the computer's dialog does.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { show, unmountAll, newDesktop } from '@/agents/testing/desktop';
import { fieldsNamed, shows, tap, type } from '@/agents/testing/knowledge-actions';
import type { PullRequestProvider } from '@axiboard/shared/git-forge-links';
import { PullRequestCreation } from '../PullRequestCreation';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

const save = jest.fn<(next: PullRequestProvider | null) => void>();
const REMOTES = [{ name: 'origin' }, { name: 'fork' }];
const CUSTOM = { customPullRequestProviders: [{ name: 'Acme', templateUrl: 'https://pr.example/$1' }, { name: 'Other', templateUrl: 'https://other.example/$1' }, 'broken'] };
const draw = (saved: PullRequestProvider | null | undefined, remotes = REMOTES, preferences: Record<string, unknown> | undefined = CUSTOM) => show(<PullRequestCreation saved={saved} remotes={remotes} preferences={preferences} onSave={save} />);

beforeEach(() => {
  newDesktop();
  save.mockClear();
});
afterEach(unmountAll);

it('starts from the first remote and main, and is taken away', async () => {
  const screen = await draw(null);
  expect(shows(screen, 'Destination Branch')).toBe(false);
  await tap(screen, 'GitHub');
  expect(save).toHaveBeenLastCalledWith({ kind: 'github', sourceRemote: 'origin', destRemote: 'origin', destBranch: 'main' });
  await tap(screen, 'Not configured');
  expect(save).toHaveBeenLastCalledWith(null);
  await tap(await draw(undefined, []), 'GitLab');
  expect(save).toHaveBeenLastCalledWith({ kind: 'gitlab', destBranch: 'main' });
});

it('changes one thing at a time', async () => {
  const saved = { kind: 'github', sourceRemote: 'origin', destRemote: 'origin', destBranch: 'main' };
  const screen = await draw(saved);
  const chips = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === 'fork');
  expect(chips).toHaveLength(2);
  await tap(screen, 'fork');
  expect(save).toHaveBeenLastCalledWith({ ...saved, sourceRemote: 'fork' });
  // The second row of the remotes is the destination's.
  type Fiber = { memoizedProps?: { onPress?: () => void }; return: Fiber | null };
  let chip = chips[1]!.unstable_fiber as unknown as Fiber;
  while (!chip.memoizedProps?.onPress) chip = chip.return!;
  await act(async () => {
    chip.memoizedProps!.onPress!();
  });
  expect(save).toHaveBeenLastCalledWith({ ...saved, destRemote: 'fork' });
  const leave = async (text: string) => {
    await type(screen, 'Destination Branch', text);
    await act(async () => {
      (fieldsNamed(screen, 'Destination Branch')[0]!.props.onBlur as () => void)();
    });
  };
  await leave(' develop ');
  expect(save).toHaveBeenLastCalledWith({ ...saved, destBranch: 'develop' });
  await leave(' ');
  expect(save).toHaveBeenLastCalledWith({ ...saved, destBranch: 'main' });
  // With one remote there is none to choose.
  expect(shows(await draw({ kind: 'github' }, [{ name: 'origin' }]), 'Source Remote')).toBe(false);
  expect(shows(await draw({ kind: 'github' }), 'Destination Remote')).toBe(true);
});

it('takes a service of the user, with its address', async () => {
  const screen = await draw({ kind: 'github', destBranch: 'main' });
  await tap(screen, 'Custom');
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'custom', name: 'Acme', templateUrl: 'https://pr.example/$1', destBranch: 'main' }));
  const custom = await draw({ kind: 'custom', name: 'Acme', templateUrl: 'https://pr.example/$1' });
  await tap(custom, 'Custom Provider: Acme');
  await tap(custom, 'Other');
  expect(save).toHaveBeenLastCalledWith({ kind: 'custom', name: 'Other', templateUrl: 'https://other.example/$1' });
  expect(shows(await draw({ kind: 'custom' }), 'Choose…')).toBe(true);
  expect(shows(await draw({ kind: 'custom' }, REMOTES, {}), 'No custom provider yet: add one as customPullRequestProviders, in the advanced preferences of all repositories.')).toBe(true);
});
