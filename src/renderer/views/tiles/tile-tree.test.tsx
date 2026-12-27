// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// mountTileTree: the leaves placed by their share of the root, the dividers between them, a divider dragged, focus and zoom.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TILE_EDGE, TILE_GAP, mountTileTree, tileHasLeaf } from './tile-tree';
import type { TileMount } from './tile-tree';
import type { TileNode, TileSplitKind } from './tile-layout-model';

const leaf = (id: string): TileNode => ({ session: id });
const CARDS: TileNode = { cards: true };
const split = (kind: TileSplitKind, a: TileNode, b: TileNode, ratio = 0.5): TileNode => ({ split: kind, ratio, a, b });

const renderLeaf = vi.fn((key: string): HTMLElement => {
  const element = document.createElement('div');
  element.dataset.key = key;
  return element;
});
const leafOf = (mount: TileMount, key: string): HTMLElement | null => mount.root.querySelector(`[data-key="${key}"]`);
const dividers = (mount: TileMount): HTMLElement[] => [...mount.root.querySelectorAll<HTMLElement>('.tile-divider')];
const dividerAt = (mount: TileMount, index: number): HTMLElement => {
  const found = dividers(mount).at(index);
  if (!found) throw new Error(`no divider ${index}`);
  return found;
};

function host(): HTMLElement {
  const container = document.createElement('div');
  document.body.append(container);
  return container;
}

/** A pointer event; jsdom has none of its own, so a mouse event carries the same fields. */
function pointer(type: string, init: { clientX?: number; clientY?: number; pointerId?: number; button?: number } = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.clientX ?? 0, clientY: init.clientY ?? 0, button: init.button ?? 0 });
  Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
  return event;
}

/** The root measures 1000 x 500, so a drag of x pixels is x / 1000 along a row. */
function measured(mount: TileMount): void {
  mount.root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
}

afterEach(() => {
  document.body.replaceChildren();
  renderLeaf.mockClear();
});

describe('mountTileTree drawing', () => {
  it('puts the root in the container with a leaf per session and a divider per split', () => {
    const container = host();
    const mount = mountTileTree(container, split('row', leaf('A'), split('col', leaf('B'), CARDS, 0.25), 0.4), { renderLeaf });
    expect(container.firstElementChild).toBe(mount.root);
    expect(mount.root.className).toBe('tile-root');
    expect(renderLeaf.mock.calls.map(([key]) => key)).toEqual(['A', 'B', 'cards']);
    expect(dividers(mount)).toHaveLength(2);
    const a = leafOf(mount, 'A');
    expect(a?.classList.contains('tile-leaf')).toBe(true);
    expect([a?.style.left, a?.style.top, a?.style.right, a?.style.bottom]).toEqual(['0px', '0px', `calc(60% + ${TILE_GAP}px)`, '0px']);
    const b = leafOf(mount, 'B');
    expect([b?.style.left, b?.style.top, b?.style.right, b?.style.bottom]).toEqual([`calc(40% + ${TILE_GAP}px)`, '0px', '0px', `calc(75% + ${TILE_GAP}px)`]);
    const rowDivider = dividerAt(mount, 0);
    const colDivider = dividerAt(mount, 1);
    expect(rowDivider.className).toBe('tile-divider tile-divider-row');
    expect([rowDivider.style.left, rowDivider.style.width, rowDivider.style.top, rowDivider.style.height]).toEqual([`calc(40% - ${TILE_GAP}px)`, `${TILE_GAP * 2}px`, '0%', '100%']);
    expect(colDivider.className).toBe('tile-divider tile-divider-col');
    expect([colDivider.style.left, colDivider.style.width, colDivider.style.top, colDivider.style.height]).toEqual(['40%', '60%', `calc(25% - ${TILE_GAP}px)`, `${TILE_GAP * 2}px`]);
  });

  it('draws nothing for no tree, and a single session fills the root', () => {
    const empty = mountTileTree(host(), null, { renderLeaf });
    expect(empty.root.children).toHaveLength(0);
    const one = mountTileTree(host(), leaf('A'), { renderLeaf });
    expect(leafOf(one, 'A')?.style.left).toBe('0px');
    expect(dividers(one)).toHaveLength(0);
  });

  it('marks the focused leaf', () => {
    const mount = mountTileTree(host(), split('row', leaf('A'), leaf('B')), { renderLeaf, focusedId: 'B' });
    expect([leafOf(mount, 'A')?.classList.contains('focused'), leafOf(mount, 'B')?.classList.contains('focused')]).toEqual([false, true]);
    mount.update(split('row', leaf('A'), leaf('B')), { focusedId: 'A' });
    expect([leafOf(mount, 'A')?.classList.contains('focused'), leafOf(mount, 'B')?.classList.contains('focused')]).toEqual([true, false]);
  });

  it('zoom shows one leaf alone over the whole root, and ignores a zoom on a leaf that is not there', () => {
    const tree = split('row', leaf('A'), leaf('B'));
    const mount = mountTileTree(host(), tree, { renderLeaf, zoomedId: 'B' });
    expect(mount.root.classList.contains('tile-zoomed')).toBe(true);
    expect([leafOf(mount, 'A')?.hidden, leafOf(mount, 'B')?.hidden]).toEqual([true, false]);
    expect([leafOf(mount, 'B')?.style.left, leafOf(mount, 'B')?.style.right]).toEqual(['0px', '0px']);
    expect(dividers(mount).every((divider) => divider.hidden)).toBe(true);
    mount.update(tree, { zoomedId: 'Z' });
    expect(mount.root.classList.contains('tile-zoomed')).toBe(false);
    expect([leafOf(mount, 'A')?.hidden, dividerAt(mount, 0).hidden]).toEqual([false, false]);
    mount.update(tree, { zoomedId: null });
    expect(mount.root.classList.contains('tile-zoomed')).toBe(false);
  });

  it('update keeps the leaves that stay, asks for the new ones and takes out those that left', () => {
    const mount = mountTileTree(host(), split('row', leaf('A'), leaf('B')), { renderLeaf });
    const a = leafOf(mount, 'A');
    const b = leafOf(mount, 'B');
    mount.update(split('row', leaf('A'), split('col', leaf('C'), leaf('D'))));
    expect(leafOf(mount, 'A')).toBe(a);
    expect(b?.parentNode).toBeNull();
    expect(renderLeaf.mock.calls.map(([key]) => key)).toEqual(['A', 'B', 'C', 'D']);
    expect(dividers(mount)).toHaveLength(2);
    mount.update(leaf('A'));
    expect(dividers(mount)).toHaveLength(0);
    expect([...mount.root.querySelectorAll('[data-key]')]).toEqual([a]);
    mount.update(null);
    expect(mount.root.children).toHaveLength(0);
  });

  it('an element that stands for a new key stays when its old key goes', () => {
    const shared = document.createElement('div');
    const mount = mountTileTree(host(), leaf('A'), { renderLeaf: () => shared });
    mount.update(leaf('B'));
    expect(shared.parentNode).toBe(mount.root);
    mount.update(null);
    expect(shared.parentNode).toBeNull();
  });

  it('destroy takes the root out of the page', () => {
    const container = host();
    const mount = mountTileTree(container, split('row', leaf('A'), leaf('B')), { renderLeaf });
    mount.destroy();
    expect(container.children).toHaveLength(0);
    mount.update(split('row', leaf('A'), leaf('B')));
    expect(mount.root.parentNode).toBeNull();
  });

  it('a tree found again keeps its leaf in the root even when it was taken out by hand', () => {
    const mount = mountTileTree(host(), leaf('A'), { renderLeaf });
    leafOf(mount, 'A')?.remove();
    mount.update(leaf('A'));
    expect(leafOf(mount, 'A')).not.toBeNull();
    expect(renderLeaf).toHaveBeenCalledTimes(1);
  });
});

describe('a divider dragged', () => {
  const setup = (onRatio = vi.fn(), tree: TileNode = split('row', leaf('A'), leaf('B'))) => {
    const mount = mountTileTree(host(), tree, { renderLeaf, onRatio });
    measured(mount);
    const divider = dividerAt(mount, 0);
    divider.setPointerCapture = vi.fn();
    divider.releasePointerCapture = vi.fn();
    return { mount, divider, onRatio };
  };

  it('resizes live along a row and tells the ratio when it is let go', () => {
    const { mount, divider, onRatio } = setup();
    divider.dispatchEvent(pointer('pointerdown'));
    expect(['tile-dragging', 'tile-dragging-row'].every((name) => mount.root.classList.contains(name))).toBe(true);
    divider.dispatchEvent(pointer('pointermove', { clientX: 250 }));
    expect(leafOf(mount, 'A')?.style.right).toBe(`calc(75% + ${TILE_GAP}px)`);
    divider.dispatchEvent(pointer('pointerup', { clientX: 250 }));
    expect(onRatio).toHaveBeenCalledWith([], 0.25);
    expect(mount.root.className).toBe('tile-root');
    expect(divider.releasePointerCapture).toHaveBeenCalledWith(1);
  });

  it('resizes along a column, by the share of the split inside its own rect', () => {
    const tree = split('row', leaf('A'), split('col', leaf('B'), leaf('C')));
    const { mount, onRatio } = setup(vi.fn(), tree);
    const divider = dividerAt(mount, 1);
    divider.setPointerCapture = vi.fn();
    divider.dispatchEvent(pointer('pointerdown'));
    expect(mount.root.classList.contains('tile-dragging-col')).toBe(true);
    divider.dispatchEvent(pointer('pointermove', { clientY: 100 }));
    divider.dispatchEvent(pointer('pointerup', { clientY: 100 }));
    expect(onRatio).toHaveBeenCalledWith(['b'], 0.2);
  });

  it('keeps the ratio within the limits while dragging', () => {
    const { divider, onRatio } = setup();
    divider.dispatchEvent(pointer('pointerdown'));
    divider.dispatchEvent(pointer('pointermove', { clientX: 5000 }));
    divider.dispatchEvent(pointer('pointerup'));
    expect(onRatio).toHaveBeenCalledWith([], 5);
  });

  it('ignores a press that is not the main button, or while another drag is going on', () => {
    const { mount, divider } = setup();
    divider.dispatchEvent(pointer('pointerdown', { button: 2 }));
    expect(mount.root.classList.contains('tile-dragging')).toBe(false);
    divider.dispatchEvent(pointer('pointerdown'));
    divider.dispatchEvent(pointer('pointerdown', { pointerId: 2 }));
    divider.dispatchEvent(pointer('pointerup', { pointerId: 2 }));
    expect(mount.root.classList.contains('tile-dragging')).toBe(true);
    divider.dispatchEvent(pointer('pointermove', { pointerId: 2, clientX: 900 }));
    expect(leafOf(mount, 'A')?.style.right).toBe(`calc(50% + ${TILE_GAP}px)`);
    divider.dispatchEvent(pointer('pointerup'));
    expect(mount.root.classList.contains('tile-dragging')).toBe(false);
  });

  it('does not tell a ratio when the divider was pressed and let go without moving, or no one listens', () => {
    const quiet = setup();
    quiet.divider.dispatchEvent(pointer('pointerdown'));
    quiet.divider.dispatchEvent(pointer('pointercancel'));
    expect(quiet.onRatio).not.toHaveBeenCalled();
    const mount = mountTileTree(host(), split('row', leaf('A'), leaf('B')), { renderLeaf });
    measured(mount);
    const divider = dividerAt(mount, 0);
    divider.dispatchEvent(pointer('pointerdown'));
    divider.dispatchEvent(pointer('pointermove', { clientX: 300 }));
    expect(() => divider.dispatchEvent(pointer('pointerup'))).not.toThrow();
  });

  it('survives a pointer that cannot be captured, and a root without a size', () => {
    const { mount, divider, onRatio } = setup();
    divider.setPointerCapture = () => {
      throw new Error('not active');
    };
    divider.releasePointerCapture = () => {
      throw new Error('not active');
    };
    mount.root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    divider.dispatchEvent(pointer('pointerdown'));
    divider.dispatchEvent(pointer('pointermove', { clientX: 10 }));
    divider.dispatchEvent(pointer('pointerup'));
    expect(onRatio).not.toHaveBeenCalled();
  });

  it('destroy ends a drag that is going on, and an end with no drag is nothing', () => {
    const { mount, divider, onRatio } = setup();
    divider.dispatchEvent(pointer('pointerdown'));
    divider.dispatchEvent(pointer('pointermove', { clientX: 400 }));
    mount.destroy();
    expect(onRatio).toHaveBeenCalledWith([], 0.4);
    divider.dispatchEvent(pointer('pointerup'));
    divider.dispatchEvent(pointer('pointermove', { clientX: 400 }));
    expect(onRatio).toHaveBeenCalledTimes(1);
  });
});

describe('a drag that ends without the pointer being let go', () => {
  const setup = (onRatio = vi.fn()) => {
    const mount = mountTileTree(host(), split('row', leaf('A'), leaf('B')), { renderLeaf, onRatio });
    measured(mount);
    const divider = dividerAt(mount, 0);
    divider.setPointerCapture = vi.fn();
    divider.releasePointerCapture = vi.fn();
    divider.dispatchEvent(pointer('pointerdown'));
    divider.dispatchEvent(pointer('pointermove', { clientX: 300 }));
    return { mount, divider, onRatio };
  };
  const dragging = (mount: TileMount): boolean => mount.root.classList.contains('tile-dragging');

  it('ends when its divider leaves the tree, with no ratio told, and the panes can be clicked again', () => {
    const { mount, divider, onRatio } = setup();
    expect(dragging(mount)).toBe(true);
    mount.update(leaf('A'));
    expect(dragging(mount)).toBe(false);
    expect(mount.root.className).toBe('tile-root');
    expect(divider.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(onRatio).not.toHaveBeenCalled();
    divider.dispatchEvent(pointer('pointermove', { clientX: 700 }));
    divider.dispatchEvent(pointer('pointerup'));
    expect(onRatio).not.toHaveBeenCalled();
    mount.update(split('row', leaf('A'), leaf('B')));
    const again = dividerAt(mount, 0);
    again.setPointerCapture = vi.fn();
    again.dispatchEvent(pointer('pointerdown'));
    expect(dragging(mount)).toBe(true);
  });

  it('a divider that stays is not the end of a drag on another one', () => {
    const mount = mountTileTree(host(), split('row', leaf('A'), split('col', leaf('B'), leaf('C'))), { renderLeaf });
    measured(mount);
    const inner = dividerAt(mount, 1);
    inner.setPointerCapture = vi.fn();
    inner.dispatchEvent(pointer('pointerdown'));
    mount.update(split('row', leaf('A'), split('col', leaf('B'), leaf('D'))));
    expect(dragging(mount)).toBe(true);
    mount.update(split('row', leaf('A'), leaf('B')));
    expect(dragging(mount)).toBe(false);
  });

  it('ends when the system takes the capture away, and tells the ratio it had', () => {
    const { mount, divider, onRatio } = setup();
    divider.dispatchEvent(pointer('lostpointercapture', { pointerId: 2 }));
    expect(dragging(mount)).toBe(true);
    divider.dispatchEvent(pointer('lostpointercapture'));
    expect(dragging(mount)).toBe(false);
    expect(onRatio).toHaveBeenCalledWith([], 0.3);
  });

  it('ends when the system cancels the pointer after a move', () => {
    const { mount, divider, onRatio } = setup();
    divider.dispatchEvent(pointer('pointercancel'));
    expect(dragging(mount)).toBe(false);
    expect(onRatio).toHaveBeenCalledWith([], 0.3);
  });

  it('ends when the window loses focus, once, and a blur with no drag is nothing', () => {
    const { mount, onRatio } = setup();
    window.dispatchEvent(new Event('blur'));
    expect(dragging(mount)).toBe(false);
    expect(onRatio).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('blur'));
    expect(onRatio).toHaveBeenCalledTimes(1);
  });

  it('listens for the blur of the window the tree is in, and of this one when it is in none', () => {
    const mount = mountTileTree(host(), split('row', leaf('A'), leaf('B')), { renderLeaf });
    measured(mount);
    const detached = Object.getOwnPropertyDescriptor(mount.root.ownerDocument, 'defaultView');
    Object.defineProperty(mount.root.ownerDocument, 'defaultView', { configurable: true, value: null });
    const divider = dividerAt(mount, 0);
    divider.setPointerCapture = vi.fn();
    divider.dispatchEvent(pointer('pointerdown'));
    window.dispatchEvent(new Event('blur'));
    expect(dragging(mount)).toBe(false);
    if (detached) Object.defineProperty(mount.root.ownerDocument, 'defaultView', detached);
    else Reflect.deleteProperty(mount.root.ownerDocument, 'defaultView');
  });
});

describe('tileHasLeaf and the constants', () => {
  it('finds a session or the cards in a tree, and nothing in no tree', () => {
    const tree = split('row', leaf('A'), split('col', leaf('B'), CARDS));
    expect([tileHasLeaf(tree, 'A'), tileHasLeaf(tree, 'B'), tileHasLeaf(tree, 'cards'), tileHasLeaf(tree, 'Z')]).toEqual([true, true, true, false]);
    expect([tileHasLeaf(leaf('A'), 'A'), tileHasLeaf(leaf('A'), 'cards'), tileHasLeaf(CARDS, 'A'), tileHasLeaf(null, 'A'), tileHasLeaf(undefined, 'A')]).toEqual([true, false, false, false, false]);
  });

  it('keeps a gap and an edge small enough to place panes', () => {
    expect(TILE_GAP).toBe(3);
    expect(TILE_EDGE).toBeLessThan(0.001);
  });
});
