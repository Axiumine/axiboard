// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { WindowTabs } from '@/windows/WindowTabs';

let mockQueue = true;
let mockVcs = { git: true, hg: false };

jest.mock('@/git/vcs', () => ({ useProjectVcs: () => mockVcs }));
jest.mock('@/merge-queue/queries', () => ({ useMergeQueueSupported: () => mockQueue }));

const onChange = jest.fn<(tab: string) => void>();
let renderer: ReturnType<typeof createRoot>;
async function show(hasSessions = true) {
  renderer = createRoot();
  await act(async () => {
    renderer.render(<WindowTabs projectId="p" hasSessions={hasSessions} active="plan" onChange={onChange} />);
  });
}

beforeEach(() => {
  mockQueue = true;
  mockVcs = { git: true, hg: false };
  onChange.mockClear();
});

describe('the tabs in the header of a project window', () => {
  it('shows the tab chosen in this window', async () => {
    await show();
    expect(await pressText(renderer, 'Queue')).toBe(true);
    expect(onChange).toHaveBeenCalledWith('queue');
  });

  it('has Sessions when the project has any', async () => {
    await show();
    expect(textsOf(renderer)).toContain('Sessions');
    await show(false);
    expect(textsOf(renderer)).not.toContain('Sessions');
  });

  it('has no Queue with a computer that does not offer it, and no tab of a repository the project lacks', async () => {
    mockQueue = false;
    mockVcs = { git: false, hg: true };
    await show();
    expect(textsOf(renderer)).not.toContain('Queue');
    expect(textsOf(renderer)).not.toContain('Git');
    expect(textsOf(renderer)).toContain('Mercurial');
    expect(textsOf(renderer)).toContain('Settings');
  });
});
