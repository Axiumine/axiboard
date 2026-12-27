// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cards of the Overview's widgets against their goldens (testing/golden/overview-grid): each shape in the states a card
// can be in, in the cards that are too low or too narrow for it, and in one column.
// Run: npx vitest run src/renderer/views/overview/overview-grid.golden.test.tsx (UPDATE_GOLDENS=1 to record them again)
/// <reference types="node" />
import path from 'node:path';
import { render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { golden } from '../../../../testing/golden-api';
import type { CardDef } from '../../../../shared/src/overview/card';
import type { Body } from '../../../../shared/src/overview/types';
import { BODIES, COLUMN_CARDS, LOW_CARDS, NOW, statesOf, TIGHT_CARDS, type CardScenario } from './overview.scenarios';
import { TROUBLE_ICON, WIDGET_ICONS } from './widget-icons';
import { WidgetCard } from './WidgetCard';

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/overview-grid/__goldens__');
const compare = process.env['UPDATE_GOLDENS'] === '1' ? golden.expectGolden : golden.matchGolden;

const svgOf = (markup: string): string => new DOMParser().parseFromString(markup, 'text/html').querySelector('svg')?.outerHTML ?? '';
const ICONS = new Map(Object.entries({ ...WIDGET_ICONS, trouble: TROUBLE_ICON }).map(([name, markup]) => [svgOf(markup), name]));

const defOf = (shape: Body['kind']): CardDef => ({
  id: 'pulls',
  tab: 'git',
  title: 'Pull requests',
  about: 'What waits for a review',
  size: { w: 6, h: 5 },
  min: { w: 3, h: 2 },
  shape,
});

/** A card as its golden has it: an icon is its name, and the number of an id does not count. */
function htmlOf({ view, h, shape = 'rows', width = 0, grows = false }: CardScenario): string {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, 0));
  const { container, unmount } = render(<WidgetCard def={defOf(shape)} view={view} h={h} grows={grows} now={NOW} onAction={() => Promise.resolve(true)} />);
  for (const svg of container.querySelectorAll('svg')) {
    const icon = document.createElement('i');
    icon.dataset['icon'] = ICONS.get(svg.outerHTML) ?? 'unknown';
    svg.replaceWith(icon);
  }
  const html = golden.normalizeHtml(container.innerHTML.replaceAll(/_r_\w+_/g, 'title-id'));
  unmount();
  return html;
}

const drawn = (cards: Record<string, CardScenario>): Record<string, { html: string }> => Object.fromEntries(Object.entries(cards).map(([name, card]) => [name, { html: htmlOf(card) }]));

afterEach(() => {
  vi.restoreAllMocks();
});

function check(name: string, cards: Record<string, { html: string }>): void {
  expect(JSON.stringify(cards)).not.toContain('unknown');
  compare(name, cards, { dir: GOLDENS });
}

/** What stands in the place of a content is the same for all of them: those states are with the rows alone. */
const WITH_CONTENT = new Set(['ready', 'failed over the last', 'a part failed']);

test.each(Object.entries(BODIES))('%s', (name, body) => {
  const states = Object.entries(statesOf(body)).filter(([state]) => name === 'rows' || WITH_CONTENT.has(state));
  const cards = drawn(Object.fromEntries(states.map(([state, view]) => [state, { view, h: 6, shape: body.kind }])));
  check(`card-${name.replaceAll(' ', '-')}`, cards);
});

test('while it is read, a card has the shape of what comes', () => {
  const shapes: Body['kind'][] = ['rows', 'figures', 'bars', 'strip', 'text', 'own'];
  check('cards-reading', drawn(Object.fromEntries(shapes.map((shape) => [shape, { view: { state: 'loading' }, h: 5, shape }]))));
});

test('cards with too much for them', () => {
  check('cards-tight', drawn(TIGHT_CARDS));
});

test('cards two rows high', () => {
  check('cards-low', drawn(LOW_CARDS));
});

test('cards in one column', () => {
  check('cards-column', drawn(COLUMN_CARDS));
});
