// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeJob } from './factory.scenarios';
import { installApi, restoreApi } from './panels.scenarios';
import { LOG_POLL_MS } from '../../../../shared/src/factory-log-text';
import { LiveLog } from './LiveLog';

const readFactoryJobFile = vi.fn();
const running = (patch = {}) => makeJob({ stage: 'build', active: true, round: 1, ...patch });

/** The file calls of the job: its names, then the text of the log asked for. */
function answer(text: string | null, names = ['build.log', 'spec.md']): void {
  readFactoryJobFile.mockImplementation((_project: string, _job: string, name: string) => Promise.resolve({ names, text: name === '' ? null : text }));
}

const tick = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  readFactoryJobFile.mockReset();
  installApi({ readFactoryJobFile });
});
afterEach(() => {
  vi.useRealTimers();
  restoreApi();
});

describe('LiveLog', () => {
  test('a job that runs nothing draws nothing and reads nothing', async () => {
    const { container } = render(<LiveLog projectId="p1" job={makeJob({ active: false })} />);
    await tick(LOG_POLL_MS * 2);
    expect(container.innerHTML).toBe('');
    expect(readFactoryJobFile).not.toHaveBeenCalled();
  });

  test('waits for output, then shows the end of the log of the stage, read again every 3 seconds', async () => {
    answer(null);
    render(<LiveLog projectId="p1" job={running()} />);
    expect(screen.getByRole('region', { name: 'Live log' })).toBeInTheDocument();
    expect(screen.getByText('Waiting for output…')).toBeInTheDocument();
    await tick(0);
    expect(screen.getByText('No output yet.')).toBeInTheDocument();
    expect(readFactoryJobFile).toHaveBeenNthCalledWith(1, 'p1', '001-export-csv', '');
    expect(readFactoryJobFile).toHaveBeenNthCalledWith(2, 'p1', '001-export-csv', 'build.log');
    answer('first line\nsecond line');
    await tick(LOG_POLL_MS);
    expect(document.querySelector('.fx-live-log')?.textContent).toBe('first line\nsecond line');
    answer('first line\nsecond line\nthird line');
    await tick(LOG_POLL_MS);
    expect(document.querySelector('.fx-live-log')?.textContent).toBe('first line\nsecond line\nthird line');
  });

  test('says there is no output yet when the log has no lines, or the stage has no log file, and does not clear a text it had', async () => {
    answer('');
    const view = render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    expect(screen.getByText('No output yet.')).toBeInTheDocument();
    answer('{"type":"system"}\n\n');
    await tick(LOG_POLL_MS);
    expect(screen.getByText('No output yet.')).toBeInTheDocument();
    answer('now there is some');
    await tick(LOG_POLL_MS);
    expect(screen.queryByText('No output yet.')).toBeNull();
    answer(null, ['spec.md']);
    await tick(LOG_POLL_MS);
    expect(document.querySelector('.fx-live-log')?.textContent).toBe('now there is some');
    view.unmount();
    answer(null, ['spec.md']);
    render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    expect(screen.getByText('No output yet.')).toBeInTheDocument();
  });

  test('shows only the last 200 lines', async () => {
    answer(Array.from({ length: 300 }, (_unused, index) => `line ${index}`).join('\n'));
    render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    const lines = (document.querySelector('.fx-live-log')?.textContent ?? '').split('\n');
    expect(lines).toHaveLength(200);
    expect(lines[0]).toBe('line 100');
  });

  test('sticks to the bottom each time the text changes', async () => {
    const tops: number[] = [];
    const proto = HTMLElement.prototype;
    Object.defineProperty(proto, 'scrollHeight', { configurable: true, get: () => 480 });
    Object.defineProperty(proto, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set: (value: number) => {
        tops.push(value);
      },
    });
    try {
      answer('one');
      render(<LiveLog projectId="p1" job={running()} />);
      await tick(0);
      answer('one\ntwo');
      await tick(LOG_POLL_MS);
      expect(tops.length).toBeGreaterThanOrEqual(2);
      expect(new Set(tops)).toEqual(new Set([480]));
    } finally {
      Reflect.deleteProperty(proto, 'scrollHeight');
      Reflect.deleteProperty(proto, 'scrollTop');
    }
  });

  test('follows the log of the stage the job is in', async () => {
    answer('review text', ['build.log', 'round-1/review-code.log']);
    render(<LiveLog projectId="p1" job={running({ stage: 'review' })} />);
    await tick(0);
    expect(readFactoryJobFile).toHaveBeenCalledWith('p1', '001-export-csv', 'round-1/review-code.log');
  });

  test('stops reading when the job stops running, and starts again when it runs', async () => {
    answer('text');
    const view = render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    view.rerender(<LiveLog projectId="p1" job={running({ active: false })} />);
    readFactoryJobFile.mockClear();
    await tick(LOG_POLL_MS * 3);
    expect(readFactoryJobFile).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Live log' })).toBeNull();
    view.rerender(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    expect(readFactoryJobFile).toHaveBeenCalled();
  });

  test('stops reading when the drawer closes', async () => {
    answer('text');
    const view = render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    view.unmount();
    readFactoryJobFile.mockClear();
    await tick(LOG_POLL_MS * 3);
    expect(readFactoryJobFile).not.toHaveBeenCalled();
  });

  test('a read that comes after the drawer closed shows nothing', async () => {
    const finishers: ((value: unknown) => void)[] = [];
    readFactoryJobFile.mockImplementation((_project: string, _job: string, name: string) =>
      name === ''
        ? Promise.resolve({ names: ['build.log'], text: null })
        : new Promise((resolve) => {
            finishers.push(resolve);
          }),
    );
    const view = render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    view.unmount();
    await act(async () => {
      finishers.forEach((finish) => finish({ names: [], text: 'late' }));
      await Promise.resolve();
    });
    expect(document.querySelector('.fx-live-log')).toBeNull();
  });

  test('a slow read is not started twice', async () => {
    readFactoryJobFile.mockReturnValue(new Promise(() => undefined));
    render(<LiveLog projectId="p1" job={running()} />);
    await tick(LOG_POLL_MS * 3);
    expect(readFactoryJobFile).toHaveBeenCalledTimes(1);
  });

  test('what cannot be read leaves the last text, and the next read tries again', async () => {
    answer('kept');
    render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    readFactoryJobFile.mockResolvedValueOnce({ error: 'gone' });
    await tick(LOG_POLL_MS);
    readFactoryJobFile.mockImplementationOnce(() => Promise.resolve({ names: ['build.log'], text: null })).mockResolvedValueOnce({ error: 'gone' });
    await tick(LOG_POLL_MS);
    readFactoryJobFile.mockImplementationOnce(() => Promise.resolve({ names: ['item.md'], text: null }));
    await tick(LOG_POLL_MS);
    readFactoryJobFile.mockRejectedValueOnce(new Error('offline'));
    await tick(LOG_POLL_MS);
    expect(document.querySelector('.fx-live-log')?.textContent).toBe('kept');
    answer('back');
    await tick(LOG_POLL_MS);
    expect(document.querySelector('.fx-live-log')?.textContent).toBe('back');
  });

  test('a new stage starts from the waiting note', async () => {
    answer('build output');
    const view = render(<LiveLog projectId="p1" job={running()} />);
    await tick(0);
    answer(null, ['build.log', 'round-1/review-code.log']);
    view.rerender(<LiveLog projectId="p1" job={running({ stage: 'review' })} />);
    expect(screen.getByText('Waiting for output…')).toBeInTheDocument();
  });
});
