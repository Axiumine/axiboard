// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run asked for from elsewhere (wanted-run.ts): once its page was read, who asked hears whether GitHub still has it.
// Run: npx vitest run src/renderer/views/actions/tab/wanted-run.test.tsx
import { expect, test, vi } from 'vitest';
import { wantedRuns, wasRunRead } from './wanted-run';

test('only its own page answers, once, and only a run that GitHub does not have is gone', () => {
  const onGone = vi.fn();
  const want = (): void => {
    wantedRuns.want('p1', '/demo', { runId: 7, onGone });
  };
  wasRunRead('p1', '/demo', { runId: 7, code: 'not-found' });
  want();
  wasRunRead('p1', '/demo', { runId: 8, code: 'not-found' });
  wasRunRead('p1', '/other', { runId: 7, code: 'not-found' });
  expect(onGone).not.toHaveBeenCalled();
  wasRunRead('p1', '/demo', { runId: '7', code: null });
  wasRunRead('p1', '/demo', { runId: 7, code: 'not-found' });
  expect(onGone).not.toHaveBeenCalled();
  want();
  wasRunRead('p1', '/demo', { runId: '7', code: 'not-found' });
  expect(onGone).toHaveBeenCalledTimes(1);
});
