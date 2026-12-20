// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ReactElement } from 'react';
import { issueKeyOf as issueFactoryKey } from '../../../../shared/src/factory-board-model';
import { useIssueFactoryKey } from './issue-key';
import type { FactoryProject } from './marks';
import { makeItem, makeJob } from './factory.scenarios';
import { installApi, restoreApi, stateOf } from './panels.scenarios';

afterEach(() => {
  restoreApi();
  vi.restoreAllMocks();
});

const factory = (over: Partial<FactoryProject> = {}): FactoryProject => ({ enabled: true, marks: new Set(), jobs: [], defaultFolder: '/demo/repo', ...over });

describe('issueFactoryKey', () => {
  test('is issue:<number> when the factory is on and the issue is of the repository it reads its issues from', () => {
    expect(issueFactoryKey(factory(), '/demo/repo', 12)).toBe('issue:12');
  });

  test.each([
    ['the factory is not known yet', null],
    ['the factory is off', factory({ enabled: false })],
    ['the issue is of another folder of the project', factory({ defaultFolder: '/demo/other' })],
    ['the factory has no default folder', factory({ defaultFolder: null })],
  ])('is null when %s', (_what, state) => {
    expect(issueFactoryKey(state, '/demo/repo', 12)).toBeNull();
  });

  test('is null while a job works on the issue, and back when that job is over or is another one\'s', () => {
    const job = (key: string, stage: 'build' | 'merged') => makeJob({ stage, item: makeItem({ key }) });
    expect(issueFactoryKey(factory({ jobs: [job('issue:12', 'build')] }), '/demo/repo', 12)).toBeNull();
    expect(issueFactoryKey(factory({ jobs: [job('issue:12', 'merged')] }), '/demo/repo', 12)).toBe('issue:12');
    expect(issueFactoryKey(factory({ jobs: [job('issue:13', 'build')] }), '/demo/repo', 12)).toBe('issue:12');
  });
});

describe('useIssueFactoryKey', () => {
  function Probe(): ReactElement {
    return <span>{useIssueFactoryKey('p-issue-key', '/demo/repo', 3) ?? 'none'}</span>;
  }

  test('reads the project\'s factory: none while it is read, then the key', async () => {
    installApi({ getFactoryState: vi.fn().mockResolvedValue(stateOf({ defaultFolder: '/demo/repo' }, { enabled: true })), onFactoryChanged: vi.fn(() => () => undefined) });
    render(<Probe />);
    expect(screen.getByText('none')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('issue:3')).toBeTruthy());
  });
});
