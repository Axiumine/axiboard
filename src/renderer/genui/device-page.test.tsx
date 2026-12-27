// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page a paired device draws an agent's interface in (device-page.tsx): it says it is ready, draws the source the
// app hands it, and tells the app what a button sends and which link it opens.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

interface Shown {
  source: string;
  onSend: (text: string) => void;
  onOpenUrl: (url: string) => void;
}
const drawn = vi.hoisted((): { props: Shown | null } => ({ props: null }));
vi.mock('./GenUiRenderer', () => ({
  default: (props: Shown) => {
    drawn.props = props;
    return <p>{props.source}</p>;
  },
}));

const show = (detail: unknown) =>
  act(async () => {
    globalThis.dispatchEvent(new CustomEvent('genui-show', { detail }));
    await Promise.resolve();
  });

beforeEach(() => {
  vi.resetModules();
  drawn.props = null;
});
afterEach(() => {
  document.body.innerHTML = '';
  Reflect.deleteProperty(globalThis, 'ReactNativeWebView');
});

test('it is ready, draws what the app hands it, and passes on what is sent and opened', async () => {
  document.body.innerHTML = '<div id="root"></div>';
  const postMessage = vi.fn<(message: string) => void>();
  Object.assign(globalThis, { ReactNativeWebView: { postMessage } });
  await import('./device-page');
  const said = (): unknown[] => postMessage.mock.calls.map(([message]): unknown => JSON.parse(message));
  expect(said()).toEqual([{ type: 'ready' }]);
  await show('root = Card()');
  expect(document.getElementById('root')?.textContent).toBe('root = Card()');
  drawn.props?.onSend('Go on');
  drawn.props?.onOpenUrl('https://example.com');
  expect(said().slice(1)).toEqual([
    { type: 'send', text: 'Go on' },
    { type: 'open', url: 'https://example.com' },
  ]);
});

test('without the app around it, or without its root, it does nothing', async () => {
  document.body.innerHTML = '<div id="root"></div>';
  await import('./device-page');
  await show('a');
  drawn.props?.onSend('nobody hears');
  vi.resetModules();
  drawn.props = null;
  document.body.innerHTML = '';
  await import('./device-page');
  expect(document.body.innerHTML).toBe('');
});
