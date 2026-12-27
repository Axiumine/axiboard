// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GenUiView never throws: when its renderer crashes it shows the message, and the source behind a toggle.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GenUiView } from './GenUiView';

vi.mock('./styles', () => ({ loadOpenUiStyles: () => Promise.resolve() }));
vi.mock('./GenUiRenderer', () => ({
  default: ({ source }: { source: string }) => {
    if (source.startsWith('throw-string')) throw 'plain text failure'; // eslint-disable-line @typescript-eslint/only-throw-error -- a non-Error is what the boundary must handle
    if (source.startsWith('throw-empty')) throw new Error('');
    if (source.startsWith('throw')) throw new Error('renderer crashed');
    return <div data-testid="rendered">{source}</div>;
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GenUiView when the renderer crashes', () => {
  it('shows the message, logs it, and keeps the source behind a toggle', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<GenUiView source="throw: this" className="mine" />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This interface could not be shown');
    expect(alert).toHaveTextContent('renderer crashed');
    expect(container.querySelector('.genui-root.mine')).not.toBeNull();
    expect(warn).toHaveBeenCalledWith('[genui] the view failed', expect.any(Error), expect.any(String));
    expect(container.querySelector('.genui-source')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Source' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(container.querySelector('.genui-source')).toHaveTextContent('throw: this');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(container.querySelector('.genui-source')).toBeNull();
  });

  it('says "Unknown error" for an error without a message, and wraps what is not an Error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const empty = render(<GenUiView source="throw-empty" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Unknown error');
    empty.unmount();
    render(<GenUiView source="throw-string" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('plain text failure');
  });

  it('tries again when the source changes, and shows the loading state meanwhile', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(<GenUiView source="throw: bad" />);
    await screen.findByRole('alert');
    rerender(<GenUiView source="good source" />);
    expect(await screen.findByTestId('rendered')).toHaveTextContent('good source');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
