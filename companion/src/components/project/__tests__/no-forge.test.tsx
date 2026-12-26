// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { newScreen } from '@/overview/testing/screen';
import { NoForge } from '../GitViewBar';

// The line beside the views of a repository that has none of GitHub or GitLab.

let screen: ReturnType<typeof newScreen>;

beforeEach(() => {
  jest.useFakeTimers();
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  jest.useRealTimers();
});

const draw = (why: string | null) => screen.draw(<NoForge hosts={['git.example.com']} why={why} reading={false} onRead={() => {}} />);

describe('a server that is neither by its name', () => {
  it('gets the command that signs glab in to it', async () => {
    await draw(null);
    expect(screen.texts().join(' ')).toContain('If it is GitLab, run glab auth login --hostname git.example.com');
  });

  it('says why the computer cannot run it, in place of the command', async () => {
    await draw('Install glab first.');
    const words = screen.texts().join(' ');
    expect(words).toContain('git.example.com: not a server known as GitHub or GitLab. Install glab first.');
    expect(words).not.toContain('glab auth login');
  });
});
