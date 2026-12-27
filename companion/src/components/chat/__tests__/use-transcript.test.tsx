// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useTranscript } from '../useTranscript';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<any>>();

jest.mock('@/store/connection', () => ({
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  onDesktopEvent: () => () => {},
  useCapability: () => true,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

const said = (text: string) => ({ type: 'user', uuid: text, message: { role: 'user', content: text } });
const answer = (text: string, cursor: number, earlier = 0) => ({ entries: [said(text)], cursor, earlier, before: 0 });

type Read = ReturnType<typeof useTranscript>;
let seen: Read;
const keep = (read: Read) => {
  seen = read;
};
function Probe({ id, on }: { id: string; on: (read: Read) => void }) {
  on(useTranscript(id));
  return null;
}
const texts = () => JSON.stringify(seen.items);

async function show(renderer: ReturnType<typeof createRoot>, id: string) {
  await act(async () => {
    renderer.render(<Probe id={id} on={keep} />);
  });
}

beforeEach(() => {
  mockRequest.mockReset();
});

describe('useTranscript when the session id changes', () => {
  it('reads the new session from its start, with nothing of the old one left', async () => {
    mockRequest.mockImplementation(async (_method, [id]) => (id === 'old' ? answer('from the old id', 40, 3) : answer('from the new id', 7)));
    const renderer = createRoot();
    await show(renderer, 'old');
    expect(texts()).toContain('from the old id');
    expect(seen.earlier).toBe(3);
    await show(renderer, 'new');
    expect(mockRequest).toHaveBeenLastCalledWith('read-session-tail', ['new', 500]);
    expect(texts()).toContain('from the new id');
    expect(texts()).not.toContain('from the old id');
    expect(seen.earlier).toBe(0);
    await act(async () => {
      renderer.unmount();
    });
  });

  it('drops the read of the old id that comes back late, and does not wait for it', async () => {
    let late: (value: unknown) => void = () => {};
    mockRequest.mockImplementation((_method, [id]) =>
      id === 'old'
        ? new Promise((resolve) => {
            late = resolve;
          })
        : Promise.resolve(answer('from the new id', 7)),
    );
    const renderer = createRoot();
    await show(renderer, 'old');
    await show(renderer, 'new');
    expect(texts()).toContain('from the new id');
    await act(async () => {
      late(answer('from the old id', 40, 3));
    });
    expect(texts()).not.toContain('from the old id');
    expect(seen.earlier).toBe(0);
    expect(seen.loading).toBe(false);
    await act(async () => {
      renderer.unmount();
    });
  });
});
