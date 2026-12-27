// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import type { CardFrame } from '@/overview/frames';
import { computer } from '@/overview/testing/fake-connection';
import { NOW, ready } from '@/overview/testing/overview';
import { projectOf } from '@/overview/testing/page';
import { newScreen, type Screen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import { WIDGET_IDS, type WidgetId } from '@axiboard/shared/overview/catalog';
import { minOf } from '@axiboard/shared/overview/layout';
import { sourcesOf, WIDGETS } from '@axiboard/shared/overview/registry';
import type { SourceAnswer } from '@axiboard/shared/overview/sources';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { Widget, type RunOf } from '../Widget';

const SIGHT = { measured: () => {}, started: () => {}, scrolled: () => {}, sized: () => {} };
const project = projectOf({ tracks: [], sessions: [] });
let now = NOW;
let screen: Screen;
let run: jest.Mock<RunOf>;

const frameOf = (id: WidgetId, width: number): CardFrame => ({ id, h: minOf(id).h, grows: false, left: 0, top: 0, width, height: 300 });
const all = (id: WidgetId, answer: SourceAnswer<never>): WidgetInput['sources'] => Object.fromEntries(sourcesOf(id).map((name) => [name, answer]));
const draw = (id: WidgetId, sources: WidgetInput['sources'], { frame = frameOf(id, 320), at = now, isOnScreen = true } = {}) =>
  screen.draw(
    <QueryClientProvider client={queryClient}>
      <Widget id={id} frame={frame} project={project} sources={sources} now={at} sight={SIGHT} isOnScreen={isOnScreen} run={run} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  now += 86_400_000;
  jest.useFakeTimers({ now });
  computer.reset();
  screen = newScreen();
  run = jest.fn<RunOf>(async () => true);
});

afterEach(async () => {
  await screen.clear();
  queryClient.clear();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

// Drawn as small as it can be made, on a phone and over the whole width of a wide window.
describe.each([320, 1200])('every widget of the catalogue, %i dp wide', (width) => {
  it.each(WIDGET_IDS.map((id) => [id]))('%s says what it is, that it is being read, and why it cannot be', async (id) => {
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const frame = frameOf(id, width);
    const { title } = WIDGETS[id];
    await draw(id, {}, { frame });
    expect(screen.texts()).toContain(title);
    await draw(id, all(id, { state: 'off', text: 'It is off here' }), { frame });
    expect(screen.texts()).toContain(title);
    await draw(id, all(id, { state: 'error', message: 'The server is not there' }), { frame });
    expect(screen.texts()).toContain(title);
    // One that reads nothing, or does without what it cannot have, has nothing to try again.
    if (screen.has('Retry')) {
      await screen.tap('Retry');
      expect(run.mock.calls).toEqual([[id, { op: 'read-again', sources: expect.any(Array) }, expect.anything()]]);
    }
    expect(warned).not.toHaveBeenCalled();
  });
});

describe('a widget', () => {
  const pulls = (title: string, updatedAt = now - 60_000) =>
    ready({
      parts: [
        {
          key: 'shop',
          name: 'shop',
          service: 'github',
          repoPath: '/work/shop',
          total: 1,
          readAt: NOW,
          items: [
            {
              service: 'github',
              repoPath: '/work/shop',
              number: 7,
              title,
              author: 'ada',
              draft: false,
              review: null,
              checks: null,
              additions: null,
              deletions: null,
              createdAt: null,
              updatedAt: new Date(updatedAt).toISOString(),
            },
          ],
        },
      ],
    }) as WidgetInput['sources']['pulls'];

  it('that fails says so in its card, and the log hears of each error once', async () => {
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = { pulls: ready({}) } as unknown as WidgetInput['sources'];
    await draw('prs', broken);
    await draw('prs', { ...broken }, { at: now + 60_000 });
    expect(screen.has('Could not show this widget.')).toBe(true);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(warned.mock.calls[0]?.[0]).toBe('The widget prs of the Overview failed');
  });

  it('is drawn again when one of its own sources changes, out of sight too, and not for the time alone there', async () => {
    const frame = frameOf('prs', 320);
    const sources = { pulls: pulls('Add the cart') };
    await draw('prs', sources, { frame });
    expect(screen.has('1m')).toBe(true);
    await draw('prs', { ...sources, issues: undefined }, { frame, at: now + 60_000, isOnScreen: false });
    expect(screen.has('1m')).toBe(true);
    await draw('prs', { pulls: pulls('Add the totals') }, { frame, at: now + 120_000, isOnScreen: false });
    expect(screen.has('#7 Add the totals')).toBe(true);
    await draw('prs', { pulls: pulls('Add the totals') }, { frame, at: now + 180_000 });
    expect(screen.has('4m')).toBe(true);
  });

  it('runs what is pressed in its own name', async () => {
    await draw('prs', { pulls: pulls('Add the cart') });
    await screen.tap(screen.labels().find((label) => label.startsWith('#7')) ?? '#7 Add the cart');
    expect(run.mock.calls.map(([id, action]) => [id, action])).toEqual([['prs', { op: 'open-pull-request', repoPath: '/work/shop', number: 7 }]]);
  });
});
