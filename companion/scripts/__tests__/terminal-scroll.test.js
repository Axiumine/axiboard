/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { TERMINAL_HTML } = require('../../src/terminal/terminal-html.generated');
const { programScroll } = require('../terminal-scroll');

/** A page `maxTop` px taller than the phone, at `top`, with rows of 10 px. */
function setup({ top = 0, maxTop = 0, row = 10 } = {}) {
  const page = {
    at: top,
    top: () => page.at,
    maxTop: () => maxTop,
    setTop: (px) => {
      page.at = px;
    },
    rowHeight: () => row,
  };
  const notches = [];
  return { page, notches, scroll: programScroll(page, (direction) => notches.push(direction)) };
}

describe('a drag over a program on the alternate screen', () => {
  it('turns the wheel once for each row, up and down', () => {
    const { notches, scroll } = setup();
    scroll.by(-30);
    scroll.by(20);
    expect(notches).toEqual([-1, -1, -1, 1, 1]);
  });

  it('keeps what is less than a row for the next move, and forgets it at the next touch', () => {
    const { notches, scroll } = setup();
    scroll.by(-6);
    expect(notches).toEqual([]);
    scroll.by(-6);
    expect(notches).toEqual([-1]);
    scroll.start();
    scroll.by(-9);
    expect(notches).toEqual([-1]);
  });

  it('scrolls the part of the screen that does not fit first, then the program', () => {
    const { page, notches, scroll } = setup({ top: 25, maxTop: 25 });
    scroll.by(-20);
    expect([page.at, notches]).toEqual([5, []]);
    scroll.by(-25);
    expect([page.at, notches]).toEqual([0, [-1, -1]]);
    scroll.by(45);
    expect([page.at, notches]).toEqual([25, [-1, -1, 1, 1]]);
  });

  it('turns nothing while the rows have no height', () => {
    const { notches, scroll } = setup({ row: 0 });
    scroll.by(-100);
    expect(notches).toEqual([]);
  });
});

test('the page carries the function and uses it on the alternate screen', () => {
  expect(TERMINAL_HTML).toContain('function programScroll(page, notch)');
  expect(TERMINAL_HTML).toContain("term.buffer.active.type === 'alternate'");
});
