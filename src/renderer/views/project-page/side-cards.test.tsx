// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// side-cards.tsx: the Overview's side column drawn into its element, with the Code graph card drawn after it, and the two binders
// that draw the column again once its Added Files or Recent Files card is on the page.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { first } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({ knRenderSideCard: vi.fn(), renderSideCards: vi.fn() }));

vi.mock('./tabs-page', () => ({ maybeMore: { knRenderSideCard: mocks.knRenderSideCard } }));
vi.mock('./tabs-calls', () => ({ own: { renderSideCards: mocks.renderSideCards } }));
vi.mock('./SideCards', async () => {
  const { useDraw } = await import('./draw');
  return {
    SideCards: () => (
      <div>
        <span id="draw">{useDraw()}</span>
        <div id="ws-kn-card" />
      </div>
    ),
  };
});

import { bindAddedFilesCard, bindRecentFilesCard, renderSideCards } from './side-cards';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1' });
let side: HTMLElement;

beforeEach(() => {
  vi.resetAllMocks();
  side = document.createElement('div');
  document.body.replaceChildren(side);
});

describe('renderSideCards', () => {
  test('draws the column, numbering each draw, and then the Code graph card in its place', () => {
    mocks.knRenderSideCard.mockResolvedValue(undefined);
    renderSideCards(project, side);
    expect(first(side, '#draw').textContent).toBe('1');
    expect(mocks.knRenderSideCard).toHaveBeenCalledWith(project, first(side, '#ws-kn-card'));
    renderSideCards(project, side);
    expect(first(side, '#draw').textContent).toBe('2');
  });

  test('a Code graph card that fails to draw is only a hint, and does not break the page', async () => {
    mocks.knRenderSideCard.mockRejectedValue(new Error('graph off'));
    expect(() => { renderSideCards(project, side); }).not.toThrow();
    await new Promise(resolve => { setTimeout(resolve, 0); });
    expect(mocks.knRenderSideCard).toHaveBeenCalledTimes(1);
  });
});

describe('the binders of the cards', () => {
  test('draw the column again when their card is on the page', () => {
    side.innerHTML = '<div id="ws-added-files-drop"></div><div id="ws-recent-files"></div>';
    bindAddedFilesCard(project, side);
    expect(mocks.renderSideCards).toHaveBeenLastCalledWith(project, side);
    bindRecentFilesCard(project, side);
    expect(mocks.renderSideCards).toHaveBeenCalledTimes(2);
  });

  test('do nothing when their card is not on the page', () => {
    bindAddedFilesCard(project, side);
    bindRecentFilesCard(project, side);
    expect(mocks.renderSideCards).not.toHaveBeenCalled();
  });
});
