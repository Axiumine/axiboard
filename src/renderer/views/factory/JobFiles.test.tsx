// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { JobFiles } from './JobFiles';
import { installApi, makeJob } from './factory.scenarios';

const readFactoryJobFile = vi.fn();
const openExternal = vi.fn();
let restore: () => void;

const files: Record<string, string | null> = {
  'spec.md': '# The spec\n\n[docs](https://example.test/docs) and [local](./x.md)\n\n<img src=x onerror="window.__hacked = true"><script>window.__hacked = true</script>',
  'gate.log': 'ok 12 tests',
  'review.patch': null,
};

beforeEach(() => {
  readFactoryJobFile.mockReset().mockImplementation((_project: string, _job: string, name: string) => Promise.resolve({ names: Object.keys(files), text: name ? (files[name] ?? null) : null }));
  openExternal.mockReset();
  restore = installApi({ readFactoryJobFile, openExternal });
  Object.assign(window, {
    marked: {
      parse: (text: string) => `<h1>${text.split('\n')[0]?.slice(2)}</h1><p><a href="https://example.test/docs">docs</a> <a href="./x.md">local</a> <a>bare</a></p><img src="x" onerror="window.__hacked = true"><script>window.__hacked = true</script>`,
    },
  });
});
afterEach(() => {
  restore();
  Reflect.deleteProperty(window, 'marked');
  Reflect.deleteProperty(window, '__hacked');
});

describe('JobFiles', () => {
  test('lists the names the engine gave', async () => {
    render(<JobFiles projectId="p1" job={makeJob()} />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'gate.log' })).toBeInTheDocument();
    expect(readFactoryJobFile).toHaveBeenCalledWith('p1', '001-export-csv', '');
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['spec.md', 'gate.log', 'review.patch']);
  });

  test('a Markdown file is shown as safe HTML; its web links go to the browser', async () => {
    const { container } = render(<JobFiles projectId="p1" job={makeJob()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'spec.md' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'The spec' })).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')?.hasAttribute('onerror')).toBe(false);
    expect(screen.getByRole('button', { name: 'spec.md' })).toHaveAttribute('aria-pressed', 'true');
    expect(readFactoryJobFile).toHaveBeenCalledWith('p1', '001-export-csv', 'spec.md');
    fireEvent.click(screen.getByRole('link', { name: 'docs' }));
    expect(openExternal).toHaveBeenCalledWith('https://example.test/docs');
    fireEvent.click(screen.getByRole('link', { name: 'local' }));
    fireEvent.click(screen.getByRole('heading', { level: 1 }));
    fireEvent.click(screen.getByText('bare'));
    expect(openExternal).toHaveBeenCalledTimes(1);
  });

  test('without a Markdown parser the text is shown as it is', async () => {
    Reflect.deleteProperty(window, 'marked');
    const { container } = render(<JobFiles projectId="p1" job={makeJob()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'spec.md' }));
    await waitFor(() => expect(container.querySelector('pre.fx-file-text')?.textContent).toContain('# The spec'));
  });

  test('a log is preformatted text; a file that is not there says so; the old text goes while another loads', async () => {
    const { container } = render(<JobFiles projectId="p1" job={makeJob()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'gate.log' }));
    await waitFor(() => expect(container.querySelector('pre.fx-file-text')?.textContent).toBe('ok 12 tests'));
    fireEvent.click(screen.getByRole('button', { name: 'review.patch' }));
    expect(container.querySelector('pre')).toBeNull();
    expect(await screen.findByText('This file is not there.')).toBeInTheDocument();
  });

  test('no files yet', async () => {
    readFactoryJobFile.mockResolvedValue({ names: [], text: null });
    render(<JobFiles projectId="p1" job={makeJob()} />);
    expect(await screen.findByText('No files yet.')).toBeInTheDocument();
  });

  test('errors, answered or thrown, are shown for the list and for a file', async () => {
    readFactoryJobFile.mockResolvedValueOnce({ error: 'No such job.' });
    const first = render(<JobFiles projectId="p1" job={makeJob()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No such job.');
    first.unmount();
    readFactoryJobFile.mockRejectedValueOnce(new Error('Gone.'));
    const second = render(<JobFiles projectId="p1" job={makeJob()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Gone.');
    second.unmount();
    readFactoryJobFile.mockRejectedValueOnce('offline');
    const third = render(<JobFiles projectId="p1" job={makeJob()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('offline');
    third.unmount();
    readFactoryJobFile.mockImplementation((_project: string, _job: string, name: string) => Promise.resolve(name ? { error: 'Cannot read it.' } : { names: ['gate.log'], text: null }));
    render(<JobFiles projectId="p1" job={makeJob()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'gate.log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot read it.');
  });

  test('the list is read again when the job changes, and an answer that comes after the panel is gone is dropped', async () => {
    const view = render(<JobFiles projectId="p1" job={makeJob()} />);
    await screen.findByRole('button', { name: 'gate.log' });
    view.rerender(<JobFiles projectId="p1" job={makeJob({ updatedAt: '2026-12-18T11:30:00.000Z' })} />);
    await waitFor(() => expect(readFactoryJobFile).toHaveBeenCalledTimes(2));
    const late: { release?: (value: unknown) => void } = {};
    readFactoryJobFile.mockReturnValueOnce(
      new Promise((resolve) => {
        late.release = resolve;
      }),
    );
    view.rerender(<JobFiles projectId="p2" job={makeJob()} />);
    view.unmount();
    late.release?.({ names: ['late.md'], text: null });
    await Promise.resolve();
  });
});
