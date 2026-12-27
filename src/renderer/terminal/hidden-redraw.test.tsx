// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The real xterm, opened in jsdom: what hidden-redraw.ts reads of it must be there.
import { createRequire } from 'node:module';
import type * as Xterm from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { skipHiddenRedraws } from './hidden-redraw';
import { pageGpu, setPageGpu } from './terminal-gpu';

// Required by Node: vitest.config.mts gives an import of xterm a stand-in.
const { Terminal } = createRequire(import.meta.url)('@xterm/xterm') as typeof Xterm;

interface Internals {
  _core: {
    _renderService: {
      _isPaused: boolean;
      _needsFullRefresh: boolean;
      _needsSelectionRefresh: boolean;
      _renderer: { value: { handleSelectionChanged(...args: unknown[]): void } };
    };
  };
}

const hasCore = (terminal: object): terminal is Internals => '_core' in terminal;

const MOUSE_ON = '\x1b[?1000h';

describe('skipHiddenRedraws', () => {
  let terminal: Xterm.Terminal;
  const written = (data: string) =>
    new Promise<void>((done) => {
      terminal.write(data, done);
    });
  const frame = () =>
    new Promise((done) => {
      requestAnimationFrame(done);
    });

  /** An open terminal whose first drawing is done. */
  async function open({ skip }: { skip: boolean }) {
    terminal = new Terminal({ cols: 20, rows: 4 });
    const element = document.body.appendChild(document.createElement('div'));
    terminal.open(element);
    if (skip) skipHiddenRedraws(terminal);
    await frame();
    if (!hasCore(terminal)) throw new Error('xterm has no _core');
    const service = terminal._core._renderService;
    const draw = vi.spyOn(service._renderer.value, 'handleSelectionChanged');
    return { service, draw };
  }

  /** A program turns mouse tracking on, and xterm has had a frame to draw. */
  async function mouseOn() {
    await written(MOUSE_ON);
    await frame();
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
    HTMLCanvasElement.prototype.getContext = () => null;
  });

  afterEach(() => {
    terminal.dispose();
    document.body.textContent = '';
    setPageGpu(undefined);
    vi.unstubAllGlobals();
  });

  it('is needed: xterm alone draws a terminal that is off screen', async () => {
    const { service, draw } = await open({ skip: false });
    service._isPaused = true;
    await mouseOn();
    expect(draw).toHaveBeenCalled();
  });

  it('draws nothing while off screen, and marks what to draw later', async () => {
    const { service, draw } = await open({ skip: true });
    service._isPaused = true;
    await mouseOn();
    expect(draw).not.toHaveBeenCalled();
    expect(service._needsSelectionRefresh).toBe(true);
    expect(service._needsFullRefresh).toBe(true);
  });

  it('draws as before while on screen', async () => {
    const { service, draw } = await open({ skip: true });
    service._isPaused = false;
    await mouseOn();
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
    await mouseOn();
    expect(draw).not.toHaveBeenCalled();
  });

  it('leaves alone what has no render service', () => {
    terminal = new Terminal();
    expect(() => skipHiddenRedraws({})).not.toThrow();
    expect(() => skipHiddenRedraws({ _core: {} })).not.toThrow();
  });
});
