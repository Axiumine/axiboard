/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the terminal page's view rests on a terminal taller than the phone
// (scripts/terminal-follow.ts), and the page itself (the one `npm install`
// built) doing it: its bridge runs on a page made up, over a real xterm that
// draws nothing.
const { Terminal } = require('@xterm/xterm');

const { TERMINAL_HTML } = require('../../src/terminal/terminal-html.generated');
const { restingTop } = require('../terminal-follow');

const ROW = 14;
const COLS = 168;
const ROWS = 48;
/** The phone's view: 28 of the 48 rows. */
const HEIGHT = 400;
/** How far down the page goes with that view. */
const BOTTOM = ROWS * ROW - HEIGHT;

const written = (term, data) => new Promise((done) => term.write(data, done));
const at = (row, column = 1) => `\x1b[${row};${column}H`;
const lines = (count) => Array.from({ length: count }, (_, i) => `line ${i}\r\n`).join('');

describe('where the view rests', () => {
  const view = { rowHeight: ROW, height: HEIGHT, maxTop: BOTTOM };

  async function top(data, over = view) {
    const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
    await written(term, data);
    return restingTop(term, over);
  }

  it('is the top for text at the top, the rows under it being empty', async () => {
    expect(await top('$ ls\r\nfile\r\n$ ')).toBe(0);
  });

  it('shows the newest text at its bottom, and lines of spaces are none', async () => {
    // The cursor on row 40, a footer on row 41.
    expect(await top(`${at(41)}footer${at(45)}     ${at(40)}> `)).toBe(41 * ROW - HEIGHT);
  });

  it('keeps the cursor in view when the text goes on far below it', async () => {
    expect(await top(`${at(48)}status${at(3)}> `)).toBe(2 * ROW);
  });

  it('is the bottom with the cursor on the last row, also on a page with room under its rows', async () => {
    expect(await top(`${lines(200)}$ `)).toBe(BOTTOM);
    expect(await top(`${lines(200)}$ `, { ...view, maxTop: BOTTOM + 3 })).toBe(BOTTOM + 3);
  });

  it('is the bottom for a full-screen program', async () => {
    expect(await top('\x1b[?1049h\x1b[Htitle')).toBe(BOTTOM);
  });

  it('counts a row the terminal does not have as empty', () => {
    const term = { rows: ROWS, buffer: { active: { type: 'normal', baseY: 0, cursorY: 30, getLine: () => undefined } } };
    expect(restingTop(term, view)).toBe(31 * ROW - HEIGHT);
  });
});

/** The page's bridge, started on a page whose view is `HEIGHT` pixels tall. */
async function openPage() {
  const bridge = [...TERMINAL_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
  const heard = {};
  let term;
  let told = () => {};
  class PageTerminal extends Terminal {
    constructor(options) {
      super(options);
      term = this;
    }
    open() {}
  }
  const wrap = {
    clientHeight: HEIGHT,
    clientWidth: 400,
    scrollLeft: 0,
    at: 0,
    get scrollHeight() {
      return Math.max(this.clientHeight, term.rows * ROW);
    },
    get scrollWidth() {
      return Math.max(this.clientWidth, term.cols * 7);
    },
    get scrollTop() {
      return this.at;
    },
    set scrollTop(px) {
      this.at = Math.max(0, Math.min(px, this.scrollHeight - this.clientHeight));
    },
    addEventListener: (type, listener) => (heard[type] = listener),
  };
  const screen = {
    get clientHeight() {
      return term.rows * ROW;
    },
    get clientWidth() {
      return term.cols * 7;
    },
  };
  const elements = { wrap, term: { style: {}, querySelector: () => screen }, hbar: { style: {} } };
  const fonts = { load: () => Promise.resolve() };
  const message = (type) => new Promise((done) => (told = (said) => said === type && done()));
  const window = {
    ReactNativeWebView: { postMessage: (text) => told(JSON.parse(text).type) },
    addEventListener: (type, listener) => (heard[`window ${type}`] = listener),
  };
  const Addon = function () {
    return { activate() {}, dispose() {}, onDidChangeResults() {} };
  };
  const globals = {
    window,
    document: { getElementById: (id) => elements[id], fonts },
    navigator: { platform: 'Linux armv8l' },
    Terminal: PageTerminal,
    FitAddon: { FitAddon: Addon },
    SearchAddon: { SearchAddon: Addon },
    // The fonts are there at once: nothing waits out the three seconds, or animates.
    setTimeout: () => 0,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  const ready = message('ready');
  new Function(...Object.keys(globals), bridge)(...Object.values(globals));
  await ready;
  const settled = () => written(term, '');
  return {
    ax: window.ax,
    term: () => term,
    top: () => wrap.scrollTop,
    async replay(data) {
      const loaded = message('loaded');
      window.ax.reset(data, COLS, ROWS);
      await loaded;
    },
    async write(data) {
      window.ax.write(data);
      await settled();
    },
    /** The keyboard opens or closes: the page is another height. */
    resizeView(height) {
      wrap.clientHeight = height;
      heard['window resize']();
    },
    /** A finger that moves `by` pixels down the view. */
    drag(by) {
      const finger = (clientY, timeStamp) => ({ touches: [{ clientX: 100, clientY }], timeStamp, preventDefault() {} });
      heard.touchstart(finger(100, 0));
      heard.touchmove(finger(100 + by, 1000));
      heard.touchend(finger(100 + by, 1000));
    },
  };
}

describe('the terminal page on a phone', () => {
  it('opens with the prompt in view when the text is at the top of a tall terminal', async () => {
    const page = await openPage();
    await page.replay('$ ls\r\nfile\r\n$ ');
    expect(page.top()).toBe(0);
  });

  it('keeps the cursor in view when the keyboard opens and after a resize', async () => {
    const page = await openPage();
    await page.replay(`${lines(20)}$ `);
    expect(page.top()).toBe(0);
    page.resizeView(150);
    expect(page.top()).toBe(21 * ROW - 150);
    page.resizeView(HEIGHT);
    page.ax.resize(COLS, 60);
    expect(page.top()).toBe(0);
  });

  it('opens at the bottom with a long scrollback or a full-screen program, as before', async () => {
    const long = await openPage();
    await long.replay(`${lines(200)}$ `);
    expect(long.top()).toBe(BOTTOM);
    const full = await openPage();
    await full.replay('\x1b[?1049h\x1b[Htitle');
    expect(full.top()).toBe(BOTTOM);
  });

  it('follows the output down, and back up after a clear', async () => {
    const page = await openPage();
    await page.replay('$ ');
    await page.write(lines(40));
    expect(page.top()).toBe(41 * ROW - HEIGHT);
    // A program that walks its cursor up to redraw, still in view: the view stays.
    await page.write('\x1b[5A');
    expect(page.top()).toBe(41 * ROW - HEIGHT);
    await page.write('\x1b[H\x1b[2J$ ');
    expect(page.top()).toBe(0);
  });

  it('leaves alone a view the user scrolled away', async () => {
    const page = await openPage();
    await page.replay(`${lines(200)}$ `);
    page.drag(200);
    const [top, line] = [page.top(), page.term().buffer.active.viewportY];
    await page.write(`${at(1)}moved`);
    expect([page.top(), page.term().buffer.active.viewportY]).toEqual([top, line]);
  });

  it('leaves alone the scrollback a mouse wheel is in', async () => {
    const page = await openPage();
    await page.replay(`${lines(200)}$ `);
    // As xterm scrolls for a wheel: the page is not told.
    page.term().scrollLines(-10);
    const line = page.term().buffer.active.viewportY;
    await page.write(`${at(1)}moved`);
    expect([page.top(), page.term().buffer.active.viewportY]).toEqual([BOTTOM, line]);
  });
});
