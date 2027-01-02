// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The real xterm, opened in jsdom: what hidden-redraw.ts reads of it must be there, and each of its ways to draw must end in
// the renderRows that is stopped.
import { createRequire } from 'node:module';
import type * as Xterm from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { skipHiddenRedraws } from './hidden-redraw';
import { pageGpu, setPageGpu } from './terminal-gpu';

// Required by Node: vitest.config.mts gives an import of xterm a stand-in.
const { Terminal } = createRequire(import.meta.url)('@xterm/xterm') as typeof Xterm;

interface Renderer {
  renderRows(start: number, end: number): void;
}
interface Internals {
  _core: {
    _createRenderer(): Renderer;
    _renderService: {
      _isPaused: boolean;
      _needsFullRefresh: boolean;
      _renderer: { value: Renderer };
      setRenderer(renderer: Renderer): void;
      refreshRows(start: number, end: number): void;
      handleResize(cols: number, rows: number): void;
    };
  };
}

const hasCore = (terminal: object): terminal is Internals => '_core' in terminal;

const MOUSE_ON = '\x1b[?1000h';
const ROWS = 4;

describe('skipHiddenRedraws', () => {
  let terminal: Xterm.Terminal;
  /** Whether the page shows the terminal; xterm hears of it a frame later. */
  let isShown: boolean;
  const written = (data: string) =>
    new Promise<void>((done) => {
      terminal.write(data, done);
    });
  const frame = () =>
    new Promise((done) => {
      requestAnimationFrame(done);
    });
  /** Long enough for what xterm keeps for an idle moment. */
  const idle = () =>
    new Promise((done) => {
      setTimeout(done, 40);
    });

  /** An open terminal whose first drawing is done; `draw` is what draws its rows, under the barrier. */
  async function open({ skip }: { skip: boolean }) {
    terminal = new Terminal({ cols: 20, rows: ROWS });
    const element = document.body.appendChild(document.createElement('div'));
    terminal.open(element);
    if (!hasCore(terminal)) throw new Error('xterm has no _core');
    const service = terminal._core._renderService;
    const draw = vi.spyOn(service._renderer.value, 'renderRows');
    if (terminal.element) terminal.element.checkVisibility = () => isShown;
    if (skip) skipHiddenRedraws(terminal);
    await frame();
    draw.mockClear();
    return { core: terminal._core, service, draw };
  }

  /** xterm's ways to draw that do not wait for a terminal to be on screen. */
  const WAYS: [string, (opened: Awaited<ReturnType<typeof open>>) => unknown][] = [
    ['the selection, refreshed as a program turns mouse tracking on', () => written(MOUSE_ON)],
    ['the focus that leaves it', () => terminal.textarea?.dispatchEvent(new FocusEvent('blur'))],
    ['a resize kept for an idle moment', ({ service }) => service.handleResize(20, ROWS)],
  ];

  beforeEach(() => {
    isShown = true;
    vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
    HTMLCanvasElement.prototype.getContext = () => null;
  });

  afterEach(() => {
    terminal.dispose();
    document.body.textContent = '';
    setPageGpu(undefined);
    vi.unstubAllGlobals();
  });

  it.each(WAYS)('is needed: xterm alone draws a terminal that is off screen, by %s', async (_way, use) => {
    const opened = await open({ skip: false });
    opened.service._isPaused = true;
    await use(opened);
    await idle();
    expect(opened.draw).toHaveBeenCalled();
  });

  it.each(WAYS)('draws nothing off screen, and marks what to draw later: %s', async (_way, use) => {
    const opened = await open({ skip: true });
    opened.service._isPaused = true;
    await use(opened);
    await idle();
    expect(opened.draw).not.toHaveBeenCalled();
    expect(opened.service._needsFullRefresh).toBe(true);
  });

  it.each(WAYS)('draws as before on screen: %s', async (_way, use) => {
    const opened = await open({ skip: true });
    await use(opened);
    await idle();
    expect(opened.draw).toHaveBeenCalled();
  });

  it('draws no rows already asked for once it is hidden, before xterm knows it, and all of them when it is back', async () => {
    const { service, draw } = await open({ skip: true });
    service.refreshRows(1, 1);
    isShown = false;
    await frame();
    expect(draw).not.toHaveBeenCalled();
    isShown = true;
    await idle();
    expect(draw).toHaveBeenCalledWith(0, ROWS - 1);
  });

  it('asks for nothing more while it stays hidden', async () => {
    const { service, draw } = await open({ skip: true });
    isShown = false;
    service.refreshRows(0, 0);
    service.refreshRows(1, 1);
    await idle();
    terminal.textarea?.dispatchEvent(new FocusEvent('blur'));
    await idle();
    expect(draw).not.toHaveBeenCalled();
  });

  it('goes by what xterm knows alone in a page that cannot say whether it shows an element', async () => {
    const { service, draw } = await open({ skip: true });
    isShown = false;
    if (terminal.element) Reflect.deleteProperty(terminal.element, 'checkVisibility');
    service.refreshRows(0, ROWS - 1);
    await idle();
    expect(draw).toHaveBeenCalled();
  });

  it('stops what draws it from then on too: WebGL comes and goes', async () => {
    const { core, service } = await open({ skip: true });
    const next = core._createRenderer();
    const draw = vi.spyOn(next, 'renderRows');
    service._isPaused = true;
    service.setRenderer(next);
    await written(MOUSE_ON);
    await idle();
    expect(draw).not.toHaveBeenCalled();
    service._isPaused = false;
    service.refreshRows(0, ROWS - 1);
    await idle();
    expect(draw).toHaveBeenCalled();
  });

  it('is applied to every terminal the page budget registers', async () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const { service, draw } = await open({ skip: false });
    pageGpu()?.register('session', terminal, document.body);
    service._isPaused = true;
    await written(MOUSE_ON);
    await frame();
    expect(draw).not.toHaveBeenCalled();
  });

  it('leaves alone what has no render service', () => {
    terminal = new Terminal();
    expect(() => skipHiddenRedraws({})).not.toThrow();
    expect(() => skipHiddenRedraws({ _core: {} })).not.toThrow();
  });
});
