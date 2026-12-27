// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewers that fill the Git Graph's slots (file-viewers.ts): destroyed when another takes the slot, when the slot is
// drawn again or has left the page, and when the viewer kept out of a panel is not put back.
import { afterEach, expect, test, vi } from 'vitest';
import { dropKeptFileView, holdFileViewer, parkFileViewer, releaseFileViewer, releaseFileViewersIn, releaseGoneFileViewers, unparkFileViewer } from './file-viewers';

const slots: HTMLElement[] = [];
const slot = (): HTMLElement => {
  const el = document.body.appendChild(document.createElement('div'));
  slots.push(el);
  return el;
};
const viewer = () => ({ destroy: vi.fn<() => void>() });

afterEach(() => {
  for (const el of slots.splice(0)) releaseFileViewer(el);
  document.body.replaceChildren();
});

test('a viewer is destroyed when another takes its slot, or when it is let go, once', () => {
  const el = slot();
  const first = viewer();
  const second = viewer();
  expect(holdFileViewer(el, first)).toBe(first);
  expect(first.destroy).not.toHaveBeenCalled();
  holdFileViewer(el, second);
  expect(first.destroy).toHaveBeenCalledTimes(1);
  releaseFileViewer(el);
  releaseFileViewer(el);
  expect(second.destroy).toHaveBeenCalledTimes(1);
});

test('what the editor does not give back is not held, and a viewer that cannot be destroyed is let go without a word', () => {
  const el = slot();
  const none = holdFileViewer<object | undefined>(el, undefined);
  expect(none).toBeUndefined();
  expect(holdFileViewer(el, 'text')).toBe('text');
  const bare = {};
  holdFileViewer(el, bare);
  const noSlot = viewer();
  expect(holdFileViewer(undefined, noSlot)).toBe(noSlot);
  expect(holdFileViewer(null, noSlot)).toBe(noSlot);
  expect(() => {
    releaseFileViewer(el);
  }).not.toThrow();
});

test('the viewers inside a container that is drawn again are destroyed, those outside it are not', () => {
  const inside = slot();
  const nested = inside.appendChild(document.createElement('div'));
  const outside = slot();
  const [a, b, c] = [viewer(), viewer(), viewer()];
  holdFileViewer(inside, a);
  holdFileViewer(nested, b);
  holdFileViewer(outside, c);
  releaseFileViewersIn(inside);
  expect([a.destroy.mock.calls.length, b.destroy.mock.calls.length, c.destroy.mock.calls.length]).toEqual([1, 1, 0]);
});

test('the viewers whose slot left the page are destroyed, but for one that is out of it for a moment', () => {
  const gone = slot();
  const parked = slot();
  const staying = slot();
  const [a, b, c] = [viewer(), viewer(), viewer()];
  holdFileViewer(gone, a);
  holdFileViewer(parked, b);
  holdFileViewer(staying, c);
  parkFileViewer(parked);
  gone.remove();
  parked.remove();
  releaseGoneFileViewers();
  expect([a.destroy.mock.calls.length, b.destroy.mock.calls.length, c.destroy.mock.calls.length]).toEqual([1, 0, 0]);
  unparkFileViewer(parked);
  releaseGoneFileViewers();
  expect(b.destroy).toHaveBeenCalledTimes(1);
});

test('a viewer kept out of a panel that is not put back is destroyed, and the state forgets it', () => {
  const host = slot();
  const kept = viewer();
  holdFileViewer(host, kept);
  const view = { host, key: 'k', scrolls: [] };
  const state: { keptFileView: { host: Element } | null } = { keptFileView: view };
  dropKeptFileView(state);
  expect(kept.destroy).toHaveBeenCalledTimes(1);
  expect(state.keptFileView).toBeNull();
  dropKeptFileView(state);
  expect(state.keptFileView).toBeNull();
});
