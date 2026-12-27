// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Start button of an issue and the factory: it carries the issue's work item key when the factory could build it,
// so that its Start menu has "Build with the factory" (project-page/start-menu.ts), and carries nothing otherwise.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { issue, setUpWorld, tearDownWorld, NWO, PATH, PROJECT } from '../../../../testing/issues-kit';
import { IssueRow } from './IssueRow';
import { must } from '../../../../testing/must';

const key = vi.hoisted(() => ({ useIssueFactoryKey: vi.fn((): string | null => null) }));
vi.mock('../factory/issue-key', () => key);

let world: ReturnType<typeof setUpWorld>;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  key.useIssueFactoryKey.mockReset();
  key.useIssueFactoryKey.mockReturnValue(null);
});

const source = { project: PROJECT, repoPath: PATH, nameWithOwner: NWO };

describe('the Start button of an issue and the factory', () => {
  test('carries issue:<number> when the factory could build the issue, and the menu opens from that button', () => {
    key.useIssueFactoryKey.mockReturnValue('issue:6');
    const view = render(<IssueRow source={source} issue={issue(6)} links={[]} onOpen={vi.fn()} />);
    const start = must(view.container.querySelector<HTMLElement>('.ws-item-start'));
    expect(key.useIssueFactoryKey).toHaveBeenCalledWith(PROJECT.id, PATH, 6);
    expect(start.getAttribute('data-factory-key')).toBe('issue:6');
    fireEvent.click(start);
    expect(world.deps.startMenu).toHaveBeenCalledWith(PROJECT, expect.objectContaining({ itemText: `${NWO}#6` }), start);
  });

  test('carries nothing when it could not', () => {
    const view = render(<IssueRow source={source} issue={issue(6)} links={[]} onOpen={vi.fn()} />);
    expect(must(view.container.querySelector<HTMLElement>('.ws-item-start')).hasAttribute('data-factory-key')).toBe(false);
  });
});
