// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TerminalRegistry, terminalRegistry } from './registry';
// The registry reads the app's openSessions through app/shell/state: the world's globals stand for it.
vi.mock('../app/shell/state', async (actual) => (await import('../../../testing/window-forward')).stateFromWindow(await actual()));

import { TerminalSlot } from './TerminalSlot';
import type { TerminalEntry } from './terminal-manager';
import { setPageGpu } from './terminal-gpu';
import { installTerminalGpu } from '../../../testing/page-names/terminal/terminal-gpu';
import type { IBuffer, IBufferNamespace, Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { partly } from '../../../testing/stand-in';
import { first, instance, must } from '../../../testing/must';

let frames: FrameRequestCallback[] = [];
let terminalsEl: HTMLElement;
let open: Map<string, TerminalEntry>;
let fits: string[];

/** A session's terminal as createTerminalEntry leaves it: a .terminal-container in #terminals, with an xterm (faked). */
function makeEntry(id: string): TerminalEntry {
  const element = document.createElement('div');
  element.className = 'terminal-container';
  element.innerHTML = '<div class="xterm"><div class="xterm-screen"></div></div>';
  terminalsEl.appendChild(element);
  const terminal = partly<Terminal>({
    buffer: partly<IBufferNamespace>({ active: partly<IBuffer>({ viewportY: 0, baseY: 0 }) }),
    resize: (cols: number, rows: number) => fits.push(`${id} ${cols}x${rows}`),
    scrollToBottom: () => {},
  });
  const fitAddon = partly<FitAddon>({ proposeDimensions: () => ({ cols: 80, rows: 24 }), fit: () => {} });
  const entry = partly<TerminalEntry>({ terminal, element, fitAddon, session: { sessionId: id }, closed: false });
  open.set(id, entry);
  return entry;
}

function runFrames(): void {
  const run = frames;
  frames = [];
  run.forEach((fn) => fn(0));
}

beforeEach(() => {
  frames = [];
  fits = [];
  terminalsEl = document.createElement('div');
  terminalsEl.id = 'terminals';
  document.body.appendChild(terminalsEl);
  open = new Map();
  Reflect.set(globalThis, 'openSessions', open);
  Reflect.set(globalThis, 'terminalsEl', terminalsEl);
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.push(fn);
    return frames.length;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, 'openSessions');
  Reflect.deleteProperty(globalThis, 'terminalsEl');
  document.body.innerHTML = '';
});

describe('TerminalRegistry', () => {
  test('adopt moves the existing terminal into the host and fits it; release gives it back', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const token = registry.adopt('s1', host);
    expect(entry.element.parentNode).toBe(host);
    expect(registry.isOwner(token)).toBe(true);
    expect(registry.owner('s1')).toBe(token);
    runFrames();
    expect(fits).toEqual(['s1 80x24']);
    registry.release(token);
    expect(entry.element.parentNode).toBe(terminalsEl);
    expect(registry.owner('s1')).toBeUndefined();
    expect(open.get('s1')).toBe(entry);
  });

  test('a later owner keeps the terminal when an earlier one releases (the new slot mounted first)', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const [a, b] = [document.createElement('div'), document.createElement('div')];
    document.body.append(a, b);
    const first = registry.adopt('s1', a);
    const second = registry.adopt('s1', b);
    registry.release(first);
    expect(entry.element.parentNode).toBe(b);
    expect(registry.isOwner(first)).toBe(false);
    expect(registry.isOwner(second)).toBe(true);
    registry.release(second);
    expect(entry.element.parentNode).toBe(terminalsEl);
  });

  test('release leaves a terminal that was moved out of the host, or closed, where it is', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const host = document.createElement('div');
    const card = document.createElement('div');
    document.body.append(host, card);
    registry.release(registry.adopt('s1', host));
    const token = registry.adopt('s1', host);
    card.appendChild(entry.element); // the grid wrapped it in a card
    registry.release(token);
    expect(entry.element.parentNode).toBe(card);
    const again = registry.adopt('s1', host);
    entry.element.remove(); // destroySession
    registry.release(again);
    expect(entry.element.isConnected).toBe(false);
  });

  test('a session without a terminal gives a token that holds nothing', () => {
    const registry = new TerminalRegistry();
    const host = document.createElement('div');
    const token = registry.adopt('none', host);
    expect(token.element).toBeNull();
    expect(registry.isOwner(token)).toBe(false);
    registry.release(token);
    registry.refit(token);
    expect(host.childNodes.length).toBe(0);
  });

  test('a re-keyed session (Codex, a fork) is still found and refitted by its owner', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('temp');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const token = registry.adopt('temp', host);
    runFrames();
    open.delete('temp');
    open.set('real', entry);
    fits = [];
    registry.refit(token);
    runFrames();
    expect(fits).toEqual(['temp 80x24']);
    expect(registry.owner('real')).toBe(token);
    registry.release(token);
    expect(entry.element.parentNode).toBe(terminalsEl);
  });

  test('the page registry reads the WebGL budget from window.terminalGpu', () => {
    const budget = { active: () => [] };
    // window.terminalGpu is the test world's name for the page's budget (testing/page-names/terminal/terminal-gpu.ts).
    installTerminalGpu();
    Reflect.set(window, 'terminalGpu', budget);
    expect(terminalRegistry.gpu).toBe(budget);
    setPageGpu(undefined);
  });
});

describe('<TerminalSlot>', () => {
  let root: Root;
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  test('holds the existing terminal while mounted, and gives it back on unmount', () => {
    const entry = makeEntry('s1');
    act(() => root.render(<TerminalSlot id="s1" className="tile-terminal" />));
    const host = first(container, '.tile-terminal');
    expect(entry.element.parentNode).toBe(host);
    expect(host.outerHTML).toBe('<div class="tile-terminal"><div class="terminal-container"><div class="xterm"><div class="xterm-screen"></div></div></div></div>');
    act(() => root.unmount());
    expect(entry.element.parentNode).toBe(terminalsEl);
  });

  test('under StrictMode (effects run twice) the terminal ends in the slot', () => {
    const entry = makeEntry('s1');
    act(() =>
      root.render(
        <StrictMode>
          <TerminalSlot id="s1" />
        </StrictMode>,
      ),
    );
    expect(entry.element.parentNode).toBe(container.firstChild);
    act(() => root.unmount());
    expect(entry.element.parentNode).toBe(terminalsEl);
  });

  test('moved 50 times between two places: the same xterm, one element, no listener left behind', () => {
    const entry = makeEntry('s1');
    const terminal = entry.terminal;
    const element = entry.element;
    const added = { window: 0, document: 0, element: 0 };
    const removed = { window: 0, document: 0, element: 0 };
    const spy = (target: EventTarget, name: keyof typeof added) => {
      const add = target.addEventListener.bind(target);
      const remove = target.removeEventListener.bind(target);
      target.addEventListener = ((...args: Parameters<EventTarget['addEventListener']>) => {
        added[name]++;
        add(...args);
      }) as EventTarget['addEventListener'];
      target.removeEventListener = ((...args: Parameters<EventTarget['removeEventListener']>) => {
        removed[name]++;
        remove(...args);
      }) as EventTarget['removeEventListener'];
    };
    spy(window, 'window');
    spy(document, 'document');
    spy(element, 'element');
    function Layout({ side }: { side: number }) {
      return (
        <>
          <div className="left">{side === 0 && <TerminalSlot key="left" id="s1" />}</div>
          <div className="right">{side === 1 && <TerminalSlot key="right" id="s1" />}</div>
        </>
      );
    }
    for (let i = 0; i < 50; i++) {
      act(() => root.render(<Layout side={i % 2} />));
      const place = first(container, i % 2 ? '.right' : '.left');
      expect(element.parentNode?.parentNode).toBe(place);
      expect(document.querySelectorAll('.terminal-container').length).toBe(1);
    }
    runFrames();
    expect(must(open.get('s1')).terminal).toBe(terminal);
    expect(must(open.get('s1')).element).toBe(element);
    expect(fits.length).toBe(50);
    act(() => root.unmount());
    expect(element.parentNode).toBe(terminalsEl);
    expect(added.element - removed.element).toBe(0);
    expect(added.window - removed.window).toBe(0);
    expect(added.document - removed.document).toBe(0);
  });

  test('two slots of the same session: the one mounted last holds it, and keeps it when the first unmounts', () => {
    const entry = makeEntry('s1');
    function Both({ first }: { first: boolean }) {
      return (
        <>
          {first && (
            <div className="a">
              <TerminalSlot id="s1" />
            </div>
          )}
          <div className="b">
            <TerminalSlot id="s1" />
          </div>
        </>
      );
    }
    act(() => root.render(<Both first />));
    expect(entry.element.parentNode?.parentNode).toBe(container.querySelector('.b'));
    act(() => root.render(<Both first={false} />));
    expect(entry.element.parentNode?.parentNode).toBe(container.querySelector('.b'));
    act(() => root.unmount());
  });

  test('hidden keeps the terminal in the slot and refits it when shown again', () => {
    const entry = makeEntry('s1');
    act(() => root.render(<TerminalSlot id="s1" />));
    runFrames();
    fits = [];
    act(() => root.render(<TerminalSlot id="s1" hidden />));
    const host = instance(container.firstChild, HTMLElement);
    expect(host.hidden).toBe(true);
    expect(entry.element.parentNode).toBe(host);
    runFrames();
    expect(fits).toEqual([]);
    act(() => root.render(<TerminalSlot id="s1" hidden={false} />));
    runFrames();
    expect(host.hidden).toBe(false);
    expect(fits).toEqual(['s1 80x24']);
    act(() => root.unmount());
  });

  test('another id moves the slot to that session: the first terminal goes home', () => {
    const one = makeEntry('s1');
    const two = makeEntry('s2');
    act(() => root.render(<TerminalSlot id="s1" />));
    act(() => root.render(<TerminalSlot id="s2" />));
    expect(one.element.parentNode).toBe(terminalsEl);
    expect(two.element.parentNode).toBe(container.firstChild);
    act(() => root.unmount());
    expect(two.element.parentNode).toBe(terminalsEl);
  });
});

// D3: the views that place terminals (tiles, dock, grid and Overview cards) say
// where in the host a terminal goes, leave the fitting to their own observers,
// and give it back to a place they name.
describe('TerminalRegistry: placing for the views', () => {
  test('adopt puts the terminal before a child of the host, and fit: false leaves the fitting to the view', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const card = document.createElement('div');
    const header = document.createElement('div');
    const footer = document.createElement('div');
    card.append(header, footer);
    document.body.appendChild(card);
    registry.adopt('s1', card, { before: footer, fit: false });
    expect([...card.children]).toEqual([header, entry.element, footer]);
    runFrames();
    expect(fits).toEqual([]);
    expect(registry.moves).toBe(1);
    // Already in the host: it stays where it is, and is not moved again.
    registry.adopt('s1', card, { before: header, fit: false });
    expect([...card.children]).toEqual([header, entry.element, footer]);
    expect(registry.moves).toBe(1);
  });

  test('release gives the terminal to the place it names, before a child, and says whether it moved it', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const other = makeEntry('s2');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const token = registry.adopt('s1', host, { fit: false });
    expect(registry.release(token, { to: terminalsEl, before: other.element })).toBe(true);
    expect([...terminalsEl.children]).toEqual([entry.element, other.element]);
    expect(registry.ownerOf(entry.element)).toBeUndefined();
    expect(registry.release(token, { to: host })).toBe(false);
    expect(entry.element.parentNode).toBe(terminalsEl);
  });

  test('restore puts a terminal back whoever holds it, and the holder then holds nothing', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const host = document.createElement('div');
    const card = document.createElement('div');
    terminalsEl.appendChild(card);
    document.body.appendChild(host);
    const token = registry.adopt('s1', host, { fit: false });
    registry.restore(entry.element, { to: terminalsEl, before: card });
    expect([...terminalsEl.children]).toEqual([entry.element, card]);
    expect(registry.isOwner(token)).toBe(false);
    expect(registry.release(token)).toBe(false);
    expect(entry.element.parentNode).toBe(terminalsEl);
  });

  test('giveBack: the owner releases a terminal in its host; one put there by other code is restored; elsewhere, nothing', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const pane = document.createElement('div');
    document.body.appendChild(pane);
    const token = registry.adopt('s1', pane, { fit: false });
    expect(registry.giveBack(entry.element, pane, { to: terminalsEl })).toBe(true);
    expect(entry.element.parentNode).toBe(terminalsEl);
    expect(registry.isOwner(token)).toBe(false);
    pane.appendChild(entry.element); // by hand, not through the registry
    expect(registry.giveBack(entry.element, pane, { to: terminalsEl })).toBe(true);
    expect(entry.element.parentNode).toBe(terminalsEl);
    expect(registry.giveBack(entry.element, pane, { to: pane })).toBe(false);
    expect(entry.element.parentNode).toBe(terminalsEl);
  });
});

describe('<TerminalSlot> for the views', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  test('with claim, the slot takes the terminal only when the claim goes up, not on mount nor on a new id', () => {
    const one = makeEntry('s1');
    const two = makeEntry('s2');
    act(() =>
      root.render(
        <StrictMode>
          <TerminalSlot id="s1" claim={0} fit={false} className="tile-pane-body" />
        </StrictMode>,
      ),
    );
    const host = instance(container.firstChild, HTMLElement);
    expect(host.className).toBe('tile-pane-body');
    expect(one.element.parentNode).toBe(terminalsEl);
    act(() =>
      root.render(
        <StrictMode>
          <TerminalSlot id="s1" claim={1} fit={false} className="tile-pane-body" />
        </StrictMode>,
      ),
    );
    expect(one.element.parentNode).toBe(host);
    act(() =>
      root.render(
        <StrictMode>
          <TerminalSlot id="s2" claim={1} fit={false} className="tile-pane-body" />
        </StrictMode>,
      ),
    );
    expect(one.element.parentNode).toBe(host);
    expect(two.element.parentNode).toBe(terminalsEl);
    runFrames();
    expect(fits).toEqual([]);
    act(() => root.unmount());
    expect(one.element.parentNode).toBe(terminalsEl);
  });

  test('a claimed terminal another host took stays there when the slot claims nothing new, and children show beside it', () => {
    const entry = makeEntry('s1');
    const card = document.createElement('div');
    document.body.appendChild(card);
    act(() =>
      root.render(
        <TerminalSlot id="s1" claim={1} fit={false}>
          <span className="stopped">Stopped</span>
        </TerminalSlot>,
      ),
    );
    const host = instance(container.firstChild, HTMLElement);
    expect([...host.children].map((n) => n.className)).toEqual(['stopped', 'terminal-container']);
    terminalRegistry.adopt('s1', card, { fit: false });
    act(() => root.render(<TerminalSlot id="s1" claim={1} fit={false} />));
    expect(entry.element.parentNode).toBe(card);
    act(() => root.render(<TerminalSlot id="s1" claim={2} fit={false} />));
    expect(entry.element.parentNode).toBe(host);
    act(() => root.unmount());
    expect(entry.element.parentNode).toBe(terminalsEl);
  });
});
