// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's avatar (avatar.tsx): a placeholder with the initial until the URL is known, then the picture, and
// every avatar of an email on screen follows the cache when its URL arrives.
// Run: npx vitest run src/renderer/views/git-graph/avatar.coverage.test.tsx
import { act, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { GitGraphAvatar, gitGraphAvatarArrived } from './avatar';
import { first } from '../../../../testing/must';
import { callLoosely, firstOf } from '../../../../testing/git-graph/kit';

afterEach(() => {
  document.body.replaceChildren();
});

test('without a URL an avatar is the initial of the email, in capitals, at the size asked', () => {
  const { container } = render(<GitGraphAvatar email="  ada@x.org " size={20} />);
  const placeholder = first(container, '.gg-avatar-placeholder');
  expect(placeholder.textContent).toBe('A');
  expect(placeholder.dataset.ggAvatarEmail).toBe('ada@x.org');
  expect(placeholder.style.width).toBe('20px');
  expect(placeholder.style.fontSize).toBe('14px');
});

test('an email that is missing or blank has a question mark, and a small avatar keeps a readable letter', () => {
  const missing = render(<GitGraphAvatar email={null} size={10} />);
  expect(missing.container.querySelector('.gg-avatar-placeholder')?.textContent).toBe('?');
  expect(first(missing.container, '.gg-avatar-placeholder').style.fontSize).toBe('8px');
  const blank = render(<GitGraphAvatar email="   " />);
  expect(blank.container.querySelector('.gg-avatar-placeholder')?.textContent).toBe('?');
  expect(first(blank.container, '.gg-avatar-placeholder').style.width).toBe('16px');
});

test('a URL known when drawing gives the picture', () => {
  const { container } = render(<GitGraphAvatar email="a@x.org" url="https://img.example/a.png" size={18} />);
  const img = firstOf(container, 'img.gg-avatar', HTMLImageElement);
  expect(img.src).toBe('https://img.example/a.png');
  expect(img.width).toBe(18);
});

test("a URL that arrives later is read from the tab's cache by every avatar of that email, and no other", () => {
  const cache = new Map<string, string | null>();
  const source = { avatarCache: cache };
  const mine = render(<GitGraphAvatar email="A@x.org" source={source} />);
  const other = render(<GitGraphAvatar email="b@x.org" source={source} />);
  expect(mine.container.querySelector('img')).toBeNull();
  cache.set('a@x.org', 'https://img.example/a.png');
  act(() => {
    gitGraphAvatarArrived('a@x.org');
  });
  expect(mine.container.querySelector('img')?.getAttribute('src')).toBe('https://img.example/a.png');
  expect(other.container.querySelector('img')).toBeNull();
  // A cache that knows the email has no picture for it keeps the placeholder.
  cache.set('b@x.org', null);
  act(() => {
    gitGraphAvatarArrived('b@x.org');
  });
  expect(other.container.querySelector('.gg-avatar-placeholder')).not.toBeNull();
});

test('an arrival nobody listens for is let go, and so is one with no email', () => {
  expect(() => {
    gitGraphAvatarArrived('nobody@x.org');
  }).not.toThrow();
  expect(() => {
    callLoosely(gitGraphAvatarArrived, undefined);
  }).not.toThrow();
});

test('an avatar that leaves the page stops listening', () => {
  const cache = new Map<string, string | null>();
  const view = render(<GitGraphAvatar email="gone@x.org" source={{ avatarCache: cache }} />);
  view.unmount();
  cache.set('gone@x.org', 'u');
  expect(() => {
    gitGraphAvatarArrived('gone@x.org');
  }).not.toThrow();
});

test('a source with no cache, or none at all, is the placeholder', () => {
  const none = render(<GitGraphAvatar email="n@x.org" source={null} />);
  expect(none.container.querySelector('.gg-avatar-placeholder')).not.toBeNull();
  const empty = render(<GitGraphAvatar email="n@x.org" source={{ avatarCache: null }} />);
  expect(empty.container.querySelector('.gg-avatar-placeholder')).not.toBeNull();
});
