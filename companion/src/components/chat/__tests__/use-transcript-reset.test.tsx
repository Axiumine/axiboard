// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useTranscript } from '../useTranscript';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<any>>();
let mockHeard: (event: string, args: unknown[]) => void = () => {};

jest.mock('@/store/connection', () => ({
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  onDesktopEvent: (listener: typeof mockHeard) => {
    mockHeard = listener;
    return () => {};
  },
  useCapability: () => true,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

const said = (text: string) => ({ type: 'user', uuid: text, message: { role: 'user', content: text } });

let seen: ReturnType<typeof useTranscript>;
const keep = (read: typeof seen) => {
  seen = read;
};
function Probe({ on }: { on: (read: typeof seen) => void }) {
  on(useTranscript('s1'));
  return null;
}

// The computer answers so when a device has been away for longer than one answer can hold (transcript-ops.ts, since).
it('starts over from the end of the conversation when the computer sends that in place of all it missed', async () => {
  mockRequest.mockResolvedValueOnce({ entries: [said('seen before')], cursor: 40, earlier: 0, before: 0 });
  const renderer = createRoot();
  await act(async () => {
    renderer.render(<Probe on={keep} />);
  });
  expect(JSON.stringify(seen.items)).toContain('seen before');

  mockRequest.mockResolvedValueOnce({ entries: [said('the latest')], cursor: 9000, reset: true, earlier: 12, before: 70 });
  await act(async () => {
    mockHeard('projects-changed', []);
  });
  expect(mockRequest).toHaveBeenLastCalledWith('read-session-entries', ['s1', 40]);
  expect(JSON.stringify(seen.items)).toContain('the latest');
  expect(JSON.stringify(seen.items)).not.toContain('seen before');
  expect(seen.earlier).toBe(12);

  mockRequest.mockResolvedValueOnce({ entries: [said('one of the twelve')], earlier: 11, before: 60 });
  await act(async () => {
    await seen.loadEarlier?.(1);
  });
  expect(mockRequest).toHaveBeenLastCalledWith('read-session-before', ['s1', 70, 1]);
  expect(seen.earlier).toBe(11);

  mockRequest.mockResolvedValueOnce({ entries: [], cursor: 9000, reset: false });
  await act(async () => {
    mockHeard('projects-changed', []);
  });
  expect(mockRequest).toHaveBeenLastCalledWith('read-session-entries', ['s1', 9000]);
  await act(async () => {
    renderer.unmount();
  });
});
