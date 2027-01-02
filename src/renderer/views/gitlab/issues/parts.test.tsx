// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces of the GitLab Issues view: the awards' emoji, the confidential mark, the tools of an issue's address and
// its Start button.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { PATH, PROJECT, TARGET, issue, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import { ConfidentialMark, IssueTools } from './parts';
import { REACTIONS, emojiOf } from '../../../../../shared/src/gitlab-reactions';
import { callsOf, must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

const source = { project: PROJECT, repoPath: PATH, target: TARGET };

test('an award is its emoji, or its name between colons when the menu has none for it', () => {
  expect(REACTIONS).toHaveLength(8);
  expect(emojiOf('tada')).toBe('🎉');
  expect(emojiOf('100')).toBe(':100:');
});

test('the confidential mark says who can see the issue', () => {
  const { container } = render(<ConfidentialMark />);
  expect(container.textContent).toBe('Confidential');
  expect(container.querySelector('span')?.title).toContain('members');
});

test("the tools copy, open here, open in a window and in the browser; Start opens the menu with the issue's text", () => {
  const { container } = render(<IssueTools source={source} issue={issue(7)} />);
  const tool = (act: string): HTMLButtonElement => must(container.querySelector<HTMLButtonElement>(`[data-act="${act}"]`));
  fireEvent.click(tool('copy-url'));
  expect(world.api.writeClipboard).toHaveBeenCalledWith('https://gitlab.com/acme/widgets/-/issues/7');
  fireEvent.click(tool('view'));
  expect(world.deps.openHere).toHaveBeenCalledWith('https://gitlab.com/acme/widgets/-/issues/7', '#7 Issue 7');
  fireEvent.click(tool('window'));
  expect(world.api.openWebWindow).toHaveBeenCalledWith('https://gitlab.com/acme/widgets/-/issues/7', '#7 Issue 7');
  fireEvent.click(tool('browser'));
  expect(world.api.openExternal).toHaveBeenCalledWith('https://gitlab.com/acme/widgets/-/issues/7');
  const start = must(container.querySelector<HTMLButtonElement>('.ws-item-start'));
  fireEvent.click(start);
  expect(world.deps.startMenu).toHaveBeenCalledTimes(1);
  const [project, kind, item, anchor] = unchecked<[unknown, string, { itemText: string; prompt: string }, Element]>(callsOf(world.deps.startMenu)[0]);
  expect([project, kind, item.itemText, anchor]).toEqual([PROJECT, 'gitlab-issues', 'acme/widgets#7', start]);
  expect(item.prompt).toContain('GitLab issue #7 of acme/widgets');
});

test('an address that is not https can be copied and opened in the browser, not in the app', () => {
  const { container } = render(<IssueTools source={source} issue={issue(7, { url: 'http://git.example.com/a/b/-/issues/7' })} />);
  expect([...container.querySelectorAll('[data-act]')].map((button) => button.getAttribute('data-act'))).toEqual(['copy-url', 'browser']);
});
