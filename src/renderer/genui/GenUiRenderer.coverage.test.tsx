// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GenUiRenderer's own logic (the theme mode, the problems list, the actions) over a stand-in for OpenUI's renderer.
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import GenUiRenderer from './GenUiRenderer';
import { nth } from '../../../testing/nth';
import { byName } from '../../../testing/must';

interface RendererProps {
  response: string;
  isStreaming: boolean;
  publishObservability: boolean;
  onAction: (event: { type: string; humanFriendlyMessage?: string; params?: unknown }) => void;
  onError: (errors: { severity?: string; message: string; hint?: string }[]) => void;
}

const seen = vi.hoisted((): { props: RendererProps | null } => ({ props: null }));
const rendererProps = (): RendererProps => {
  if (!seen.props) throw new Error('the renderer was not drawn');
  return seen.props;
};

vi.mock('@openuidev/react-lang', () => ({
  Renderer: (props: RendererProps) => {
    seen.props = props;
    return <div data-testid="openui" />;
  },
}));
vi.mock('@openuidev/react-ui', () => ({
  ThemeProvider: ({ mode, children }: { mode: string; children: ReactNode }) => <div data-provider-mode={mode}>{children}</div>,
}));
vi.mock('@openuidev/react-ui/genui-lib', () => ({ openuiLibrary: { name: 'library' } }));

const win = byName(window);
afterEach(() => {
  delete win.AppTheme;
  delete win.api;
  vi.restoreAllMocks();
});

// The same object at every read: useSyncExternalStore draws again for a new one.
const themed = (type: string) => {
  const theme = { type };
  win.AppTheme = { current: () => theme };
};

describe('GenUiRenderer', () => {
  it('hands OpenUI the source, the library and no streaming or observability', () => {
    render(<GenUiRenderer source="root = Stack([])" />);
    expect(rendererProps()).toMatchObject({ response: 'root = Stack([])', isStreaming: false, publishObservability: false });
  });

  it.each([
    ['light', 'light'],
    ['hcLight', 'light'],
    ['dark', 'dark'],
    ['hcDark', 'dark'],
  ])('draws a %s app theme in %s mode', (type, mode) => {
    themed(type);
    const { container } = render(<GenUiRenderer source="x" className="mine" />);
    expect(container.querySelector('[data-provider-mode]')).toHaveAttribute('data-provider-mode', mode);
    expect(container.querySelector('.genui-root.mine')).toHaveAttribute('data-genui-mode', mode);
  });

  it("draws the app's own dark look when no theme is set", () => {
    const { container } = render(<GenUiRenderer source="x" />);
    expect(container.querySelector('.genui-root')).toHaveAttribute('data-genui-mode', 'dark');
  });

  it('lists what stops the UI, with its hints cut at 240 characters, and leaves warnings out', () => {
    const { container } = render(<GenUiRenderer source="the source" />);
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => rendererProps().onError([{ severity: 'warning', message: 'only a warning' }]));
    expect(screen.queryByRole('alert')).toBeNull();
    const long = 'x'.repeat(300);
    act(() =>
      rendererProps().onError([
        { severity: 'warning', message: 'a warning' },
        { severity: 'error', message: long, hint: 'try this' },
        { severity: 'error', message: 'short' },
      ]),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('This interface has problems');
    const items = container.querySelectorAll('.genui-error-item');
    expect(items).toHaveLength(2);
    expect(nth(items, 0).querySelector('.genui-error-message')?.textContent).toBe(`${'x'.repeat(240)}…`);
    expect(nth(items, 0).querySelector('.genui-error-hint')?.textContent).toBe('try this');
    expect(nth(items, 1).querySelector('.genui-error-hint')).toBeNull();
    expect(screen.queryByText('the source')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Source' });
    fireEvent.click(toggle);
    expect(screen.getByText('the source')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByText('the source')).toBeNull();
    act(() => rendererProps().onError([]));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends a continue_conversation to onSend and opens an http link through window.api', () => {
    const onSend = vi.fn();
    const openExternal = vi.fn();
    win.api = { openExternal };
    render(<GenUiRenderer source="x" onSend={onSend} />);
    act(() => rendererProps().onAction({ type: 'continue_conversation', humanFriendlyMessage: 'Approve' }));
    expect(onSend).toHaveBeenCalledWith('Approve');
    act(() => rendererProps().onAction({ type: 'open_url', params: { url: 'https://example.com/docs' } }));
    expect(openExternal).toHaveBeenCalledWith('https://example.com/docs');
  });

  it('opens nothing when the page has no api', () => {
    expect(() => {
      render(<GenUiRenderer source="x" />);
      act(() => rendererProps().onAction({ type: 'open_url', params: { url: 'https://example.com' } }));
    }).not.toThrow();
  });
});
