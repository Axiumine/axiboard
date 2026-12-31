// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panes of the Session tab's split: a pane's header and presses (createTilePane), what it says of its session, its
// terminal coming and going (fillTilePane, disposeTilePane), Resume and Open in new window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../split/launch-specs', async () => (await import('./tile-view.scenarios')).modules['../split/launch-specs']);
vi.mock('../split/session-split', async () => (await import('./tile-view.scenarios')).modules['../split/session-split']);
vi.mock('../../app/shell/activity', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/activity']);
vi.mock('../../app/shell/core', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/core']);
vi.mock('../../app/shell/open-session', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/open-session']);
vi.mock('../../app/shell/running', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/running']);
vi.mock('../../terminal/terminal-manager', async () => (await import('./tile-view.scenarios')).modules['../../terminal/terminal-manager']);
vi.mock('../../ui/context-menu', async () => (await import('./tile-view.scenarios')).modules['../../ui/context-menu']);
vi.mock('../commands/page-calls', async () => (await import('./tile-view.scenarios')).modules['../commands/page-calls']);
vi.mock('../projects/helpers-island', async () => (await import('./tile-view.scenarios')).modules['../projects/helpers-island']);
vi.mock('../projects/menus-items', async () => (await import('./tile-view.scenarios')).modules['../projects/menus-items']);
vi.mock('../projects/drawers-render', async () => (await import('./tile-view.scenarios')).modules['../projects/drawers-render']);
vi.mock('../overview/overview', async () => (await import('./tile-view.scenarios')).modules['../overview/overview']);
vi.mock('../session-window/host', async () => (await import('./tile-view.scenarios')).modules['../session-window/host']);
vi.mock('../sessions-tab/sessions-tab', async () => (await import('./tile-view.scenarios')).modules['../sessions-tab/sessions-tab']);
vi.mock('../files/file-panel', async () => (await import('./tile-view.scenarios')).modules['../files/file-panel']);
vi.mock('../task-runner/task-runner', async () => (await import('./tile-view.scenarios')).modules['../task-runner/task-runner']);
vi.mock('../../terminal/terminal-gpu', async () => (await import('./tile-view.scenarios')).modules['../../terminal/terminal-gpu']);
vi.mock('../../app/keymap/keymap', async () => (await import('./tile-view.scenarios')).modules['../../app/keymap/keymap']);

// The note of a session back from Later is a pane's own read of main (TilePane.test.tsx gives it an answer).
vi.mock('../agent-profiles/QualityBar', () => ({ ResumeNote: () => null }));
const showAskMenu = vi.hoisted(() => vi.fn());
vi.mock('../agent-profiles/ask-session-menu', () => ({ showAskMenu }));

import { app, ideLostSessions, openSessions, sessionBusyState, setSessionWindowInfo } from '../../app/shell/state';
import { addSession, filePanel, fns, observers, resetWorld, resizeTo, runFrames } from './tile-view.scenarios';
import { createTilePane, disposeTilePane, fillTilePane, paintTilePane, paintTilePaneHeader, paintTilePaneState, popOutTilePane, resumeTilePane, tilePaneButtons, tilePaneStatus, tileState } from './tile-view';
import type { TilePaneActions, TilePaneElement } from './tile-view';
import * as view from './tile-view';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

function actionsOf(extra: Partial<TilePaneActions> = {}): TilePaneActions {
  return {
    split: vi.fn(),
    maximize: vi.fn(),
    remove: vi.fn(),
    menu: vi.fn(() => [{ label: 'Pane menu' }]),
    focus: vi.fn(),
    focused: vi.fn(() => true),
    files: true,
    ...extra,
  };
}
const pane = (id: string, actions = actionsOf()): TilePaneElement => {
  const made = createTilePane(id, actions);
  document.body.append(made);
  return made;
};
const btn = (made: Element, name: string): HTMLButtonElement => {
  const found = made.querySelector<HTMLButtonElement>(`.tile-btn-${name}`);
  if (!found) throw new Error(`no ${name} button`);
  return found;
};
const part = (made: Element, selector: string): HTMLElement => {
  const found = made.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
const press = (target: Element, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...init });
  target.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  resetWorld(view);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createTilePane', () => {
  it('makes the pane of a session: a header over a body, with the buttons of the session', () => {
    const made = pane('S1');
    expect(made.className).toBe('tile-pane');
    expect(made.dataset.sessionId).toBe('S1');
    expect([...made.children].map((child) => child.className)).toEqual(['tile-pane-header', 'tile-pane-body']);
    expect(['commands', 'improve', 'files', 'window', 'split', 'max', 'remove', 'stop', 'more'].map((name) => btn(made, name).title)).toEqual(['Commands', 'Improve prompt', 'Browse project files', 'Open in new window', 'Split', 'Maximize', 'Remove from split', 'Stop session', 'More']);
    expect(btn(made, 'files').hidden).toBe(false);
    expect(btn(made, 'split').innerHTML).toContain('<svg');
  });

  it('hides Browse files for a pane whose actions have no files', () => {
    expect(btn(pane('S1', actionsOf({ files: false })), 'files').hidden).toBe(true);
  });

  it('a press in the pane gives it the focus, and on a header that does not drag the terminal gets the keys', () => {
    const actions = actionsOf();
    const made = pane('S1', actions);
    const header = part(made, '.tile-pane-header');
    const body = part(made, '.tile-pane-body');
    expect(press(body).defaultPrevented).toBe(false);
    expect(actions.focus).toHaveBeenLastCalledWith('S1', { focusTerminal: false });
    expect(press(header).defaultPrevented).toBe(true);
    expect(actions.focus).toHaveBeenLastCalledWith('S1', { focusTerminal: true });
    header.draggable = true;
    expect(press(header).defaultPrevented).toBe(false);
    expect(actions.focus).toHaveBeenLastCalledWith('S1', { focusTerminal: false });
  });

  it('a press with another button, or on a button, is not the pane taking the focus', () => {
    const actions = actionsOf();
    const made = pane('S1', actions);
    press(part(made, '.tile-pane-body'), { button: 2 });
    press(btn(made, 'max'));
    expect(actions.focus).not.toHaveBeenCalled();
  });

  it("typing in the pane's terminal gives it the focus when it has not got it", () => {
    const focused = vi.fn(() => false);
    const actions = actionsOf({ focused });
    const made = pane('S1', actions);
    const textarea = document.createElement('textarea');
    textarea.className = 'xterm-helper-textarea';
    part(made, '.tile-pane-body').append(textarea);
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(actions.focus).toHaveBeenCalledWith('S1', { focusTerminal: false });
    vi.mocked(actions.focus).mockClear();
    focused.mockReturnValue(true);
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    part(made, '.tile-pane-name').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(actions.focus).not.toHaveBeenCalled();
  });

  it('follows the id of a re-keyed pane in what it asks of the actions', () => {
    const actions = actionsOf();
    const made = pane('S1', actions);
    made.dataset.sessionId = 'S2';
    press(part(made, '.tile-pane-body'));
    expect(actions.focus).toHaveBeenCalledWith('S2', { focusTerminal: false });
  });
});

describe('the buttons of a pane', () => {
  it('Commands opens the palette at the button, or closes it when it is open there', () => {
    const actions = actionsOf();
    const made = pane('S1', actions);
    btn(made, 'commands').click();
    expect(actions.focus).toHaveBeenCalledWith('S1', { focusTerminal: false });
    expect(fns.openCommandPalette).toHaveBeenCalledWith({ anchor: btn(made, 'commands') });
    fns.commandPaletteOpenAt.mockReturnValue(true);
    btn(made, 'commands').click();
    expect(fns.closeCommandPalette).toHaveBeenCalledTimes(1);
    expect(fns.openCommandPalette).toHaveBeenCalledTimes(1);
  });

  it('a button that works on the session does nothing when the pane could not take the focus', () => {
    const made = pane('S1', actionsOf({ focused: vi.fn(() => false) }));
    btn(made, 'commands').click();
    btn(made, 'improve').click();
    btn(made, 'files').click();
    expect([fns.openCommandPalette, fns.openPromptImprover, fns.toggleProjectBrowser].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('Ask opens the menu of the agents under its button, for the session of the pane', () => {
    const made = pane('S1');
    btn(made, 'ask').click();
    expect(showAskMenu).toHaveBeenCalledWith('S1', btn(made, 'ask'));
  });

  it('Improve prompt opens the improver, and Browse files toggles the panel and paints the pane', () => {
    addSession('S1');
    tileState.panes.set('S1', pane('S1'));
    const made = must(tileState.panes.get('S1'));
    btn(made, 'improve').click();
    expect(fns.openPromptImprover).toHaveBeenCalledWith({ anchor: btn(made, 'improve') });
    filePanel.currentPanel.sessionId = 'S1';
    filePanel.state.set('S1', { explorerVisible: true });
    btn(made, 'files').click();
    expect(fns.toggleProjectBrowser).toHaveBeenCalledTimes(1);
    expect(btn(made, 'files').getAttribute('aria-pressed')).toBe('true');
  });

  it('Open in new window, Maximize, Remove, Stop and More go to their actions', async () => {
    const actions = actionsOf();
    const made = pane('S1', actions);
    addSession('S1');
    btn(made, 'window').click();
    expect(fns.popOutSession).toHaveBeenCalledWith('S1');
    btn(made, 'max').click();
    expect(actions.maximize).toHaveBeenCalledWith('S1');
    btn(made, 'remove').click();
    expect(actions.remove).toHaveBeenCalledWith('S1');
    btn(made, 'stop').click();
    await vi.waitFor(() => expect(fns.confirmAndStopSession).toHaveBeenCalledWith('S1'));
    btn(made, 'more').click();
    expect(fns.showContextMenu).toHaveBeenCalledWith([{ label: 'Pane menu' }], { anchor: btn(made, 'more') });
  });

  it('Split shows the menu of what it starts, or splits straight away without one', () => {
    const items = [{ label: 'Like this one' }];
    const withMenu = actionsOf({ splitMenu: vi.fn(() => items) });
    btn(pane('S1', withMenu), 'split').click();
    const [shownItems, shownAt] = fns.showContextMenu.mock.calls.at(0) ?? [];
    expect(shownItems).toBe(items);
    expect(shownAt?.anchor?.className).toContain('tile-btn-split');
    expect(withMenu.split).not.toHaveBeenCalled();
    const emptyMenu = actionsOf({ splitMenu: vi.fn(() => []) });
    btn(pane('S2', emptyMenu), 'split').click();
    expect(emptyMenu.split).toHaveBeenCalledWith('S2');
    const noMenu = actionsOf();
    btn(pane('S3', noMenu), 'split').click();
    expect(noMenu.split).toHaveBeenCalledWith('S3');
    const nullMenu = actionsOf({ splitMenu: vi.fn(() => null) });
    btn(pane('S4', nullMenu), 'split').click();
    expect(nullMenu.split).toHaveBeenCalledWith('S4');
  });

  it('the header: a click focuses the terminal of a pane that drags, a double click maximizes, a right click opens the menu', () => {
    const actions = actionsOf();
    const made = pane('S1', actions);
    const header = part(made, '.tile-pane-header');
    header.click();
    expect(actions.focus).not.toHaveBeenCalled();
    header.draggable = true;
    header.click();
    expect(actions.focus).toHaveBeenCalledWith('S1', { focusTerminal: true });
    vi.mocked(actions.focus).mockClear();
    header.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 1 }));
    btn(made, 'max').click();
    expect(actions.focus).not.toHaveBeenCalled();
    header.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(actions.maximize).toHaveBeenCalledWith('S1');
    vi.mocked(actions.maximize).mockClear();
    btn(made, 'max').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(actions.maximize).not.toHaveBeenCalled();
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 });
    header.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(fns.showContextMenu).toHaveBeenCalledWith([{ label: 'Pane menu' }], { x: 12, y: 34 });
  });
});

describe('a pane that fits its terminal', () => {
  it('fits it once per frame when the body is resized, and keeps it at the bottom', () => {
    const made = pane('S1');
    const body = part(made, '.tile-pane-body');
    const entry = addSession('S1');
    body.append(entry.element);
    resizeTo(body, 400, 300);
    resizeTo(body, 500, 300);
    expect(fns.fitAndScroll).not.toHaveBeenCalled();
    runFrames();
    expect(fns.safeFit).toHaveBeenCalledTimes(1);
    expect(entry.terminal.scrollToBottom).toHaveBeenCalledTimes(1);
    fns.isAtBottom.mockReturnValue(false);
    resizeTo(body, 400, 300);
    runFrames();
    expect(fns.safeFit).toHaveBeenCalledTimes(2);
    expect(entry.terminal.scrollToBottom).toHaveBeenCalledTimes(1);
  });

  it('does not fit for an empty box, a terminal that is not in the body, or one that fails', () => {
    const made = pane('S1');
    const body = part(made, '.tile-pane-body');
    resizeTo(body, 0, 300);
    resizeTo(body, 300, 0);
    observers.find((observer) => observer.target === body)?.callback([], partly<ResizeObserver>({}));
    runFrames();
    const entry = addSession('S1');
    resizeTo(body, 400, 300);
    runFrames();
    body.append(entry.element);
    entry.element.remove();
    resizeTo(body, 400, 300);
    runFrames();
    expect(fns.safeFit).not.toHaveBeenCalled();
    body.append(entry.element);
    fns.isAtBottom.mockImplementation(() => {
      throw new Error('closed');
    });
    resizeTo(body, 400, 300);
    expect(() => runFrames()).not.toThrow();
    expect(fns.safeFit).not.toHaveBeenCalled();
  });

  it('does not fit for a session that has no terminal any more', () => {
    const made = pane('Gone');
    resizeTo(part(made, '.tile-pane-body'), 400, 300);
    runFrames();
    expect(fns.safeFit).not.toHaveBeenCalled();
  });
});

describe('what a pane says of its session', () => {
  it('tilePaneStatus: running, busy while running, IDE off when it kept running, IDE on', () => {
    app.activePtyIds.add('R').add('B').add('L');
    sessionBusyState.set('B', true);
    sessionBusyState.set('S', true);
    ideLostSessions.add('L');
    ideLostSessions.add('S');
    filePanel.state.set('R', { mcpActive: true });
    expect(tilePaneStatus('R')).toEqual({ running: true, busy: false, ideLost: false, ide: true, label: 'Running' });
    expect(tilePaneStatus('B')).toEqual({ running: true, busy: true, ideLost: false, ide: false, label: 'Running' });
    expect(tilePaneStatus('L')).toEqual({ running: true, busy: false, ideLost: true, ide: false, label: 'Running · IDE off' });
    expect(tilePaneStatus('S')).toEqual({ running: false, busy: false, ideLost: false, ide: false, label: 'Stopped' });
  });

  it('tilePaneButtons: what the session has, and nothing for a session that is not known', () => {
    const live = addSession('S1', { shadow: true });
    expect(live.session).toBeDefined();
    const session = { sessionId: 'S1' };
    expect(tilePaneButtons('S1', session, { running: true })).toEqual({ commands: true, improve: true, window: true, windowOpen: true, split: true, stop: true });
    expect(tilePaneButtons('S1', { sessionId: 'S1', archived: 1 }, { running: false })).toEqual({ commands: true, improve: true, window: false, windowOpen: true, split: false, stop: false });
    expect(tilePaneButtons('Closed', session, { running: false })).toEqual({ commands: false, improve: false, window: true, windowOpen: false, split: true, stop: false });
    expect(tilePaneButtons('S1', null, { running: false })).toEqual({ commands: false, improve: false, window: false, windowOpen: true, split: false, stop: false });
    fns.sessionHasCommandCatalog.mockReturnValue(false);
    fns.sessionCanImprove.mockReturnValue(false);
    expect(tilePaneButtons('S1', session, { running: false })).toMatchObject({ commands: false, improve: false });
    setSessionWindowInfo({ sessionId: 'S1' });
    expect(tilePaneButtons('S1', session, { running: false })).toMatchObject({ window: false, split: true });
  });

  it('paints the dot, the state, the id, IDE Emulation and the buttons of the session', () => {
    addSession('0123456789abcdef');
    const made = pane('0123456789abcdef');
    paintTilePaneState(made, '0123456789abcdef', true);
    expect(part(made, '.tile-pane-dot').className).toContain('running');
    expect(part(made, '.tile-pane-status').textContent).toBe('Running');
    expect([part(made, '.tile-pane-id-head').textContent, part(made, '.tile-pane-id-tail').textContent]).toEqual(['01234567', '89abcdef']);
    expect(part(made, '.tile-pane-ide').hidden).toBe(true);
    expect(btn(made, 'max').className).toContain('active');
    expect(btn(made, 'stop').hidden).toBe(false);
    sessionBusyState.set('0123456789abcdef', true);
    ideLostSessions.add('0123456789abcdef');
    filePanel.state.set('0123456789abcdef', { mcpActive: true });
    paintTilePaneState(made, '0123456789abcdef', false);
    expect(part(made, '.tile-pane-dot').className).toContain('busy');
    expect(part(made, '.tile-pane-status').title).toContain('kept running while Axiboard was closed');
    expect(part(made, '.tile-pane-ide').hidden).toBe(false);
    expect(btn(made, 'max').className).not.toContain('active');
  });

  it('paints a stopped session with the window button saying what it does', () => {
    const made = pane('S1');
    paintTilePaneState(made, 'S1', false);
    expect(part(made, '.tile-pane-dot').className).toContain('stopped');
    expect(btn(made, 'stop').hidden).toBe(true);
    expect(btn(made, 'window').title).toBe('Open in new window');
    addSession('S1', { shadow: true, running: false });
    paintTilePaneState(made, 'S1', false);
    expect(btn(made, 'window').title).toBe('Show window');
    expect(btn(made, 'files').getAttribute('aria-pressed')).toBe('false');
  });

  it('paintTilePane paints the pane of a session in the layout, and nothing for one that is not', () => {
    addSession('S1');
    const made = pane('S1');
    tileState.panes.set('S1', made);
    tileState.zoomedId = 'S1';
    paintTilePane('S1');
    expect(btn(made, 'max').className).toContain('active');
    expect(() => paintTilePane('Z')).not.toThrow();
  });

  it('paintTilePaneHeader gives the name of a known session, and paints a session it does not know', () => {
    addSession('S1');
    const made = pane('S1');
    paintTilePaneHeader(made, 'S1', false);
    expect(part(made, '.tile-pane-name').textContent).toBe('Title S1');
    const unknown = pane('Z');
    paintTilePaneHeader(unknown, 'Z', false);
    expect(part(unknown, '.tile-pane-name').textContent).toBe('');
    expect(part(unknown, '.tile-pane-status').textContent).toBe('Stopped');
  });
});

describe('fillTilePane and disposeTilePane', () => {
  it('a pane takes the terminal of its session, named and marked, and says so', () => {
    const entry = addSession('S1', { visible: true });
    const made = pane('S1');
    tileState.panes.set('S1', made);
    expect(fillTilePane('S1')).toBe(true);
    expect(entry.element.parentElement).toBe(part(made, '.tile-pane-body'));
    expect(entry.element.classList.contains('tile-mode')).toBe(true);
    expect(part(made, '.tile-pane-name').textContent).toBe('Title S1');
    expect(made.classList.contains('tile-pane-closed')).toBe(false);
    expect(fillTilePane('S1')).toBe(false);
  });

  it('a terminal in an overview card stays there', () => {
    const entry = addSession('S1');
    entry.element.classList.add('ov-mode');
    const made = pane('S1');
    tileState.panes.set('S1', made);
    expect(fillTilePane('S1')).toBe(false);
    expect(entry.element.parentElement?.id).toBe('terminals');
  });

  it('a session with no terminal makes a pane that says Stopped with Resume, named by its id when it is not known', () => {
    const made = pane('S1');
    tileState.panes.set('S1', made);
    addSession('S1', { open: false, running: false });
    expect(fillTilePane('S1')).toBe(false);
    expect(made.classList.contains('tile-pane-closed')).toBe(true);
    expect(part(made, '.tile-pane-state').textContent).toBe('Stopped');
    const lost = pane('Lost');
    tileState.panes.set('Lost', lost);
    fillTilePane('Lost');
    expect(part(lost, '.tile-pane-name').textContent).toBe('Lost');
    expect(fillTilePane('Nobody')).toBe(false);
  });

  it('disposing a pane gives the terminal back to the page, fitted when it was on screen, and stops the observer', () => {
    const entry = addSession('S1', { visible: true });
    const made = pane('S1');
    tileState.panes.set('S1', made);
    fillTilePane('S1');
    disposeTilePane(made);
    expect(entry.element.parentElement?.id).toBe('terminals');
    expect(entry.element.classList.contains('tile-mode')).toBe(false);
    expect(fns.fitAndScroll).toHaveBeenCalledWith(entry);
    expect(made.isConnected).toBe(false);
    expect(observers.some((observer) => observer.disconnected)).toBe(true);
  });

  it('disposing a pane does not fit a terminal that is hidden, or one the session no longer owns', () => {
    const hidden = addSession('S1');
    const first = pane('S1');
    tileState.panes.set('S1', first);
    fillTilePane('S1');
    disposeTilePane(first);
    expect(fns.fitAndScroll).not.toHaveBeenCalled();
    const other = addSession('S2', { visible: true });
    const second = pane('S2');
    tileState.panes.set('S2', second);
    fillTilePane('S2');
    openSessions.delete('S2');
    disposeTilePane(second);
    expect(fns.fitAndScroll).not.toHaveBeenCalled();
    expect([hidden.element.isConnected, other.element.isConnected]).toEqual([true, true]);
    const bare = pane('S3');
    expect(() => disposeTilePane(bare)).not.toThrow();
    const unobserved = pane('S4');
    delete unobserved.tileResize;
    expect(() => disposeTilePane(unobserved)).not.toThrow();
  });
});

describe('Open in new window and Resume', () => {
  it('opens a window for a session, or shows the one it has', () => {
    addSession('S1');
    addSession('S2', { shadow: true });
    popOutTilePane('S1');
    popOutTilePane('S2');
    expect(fns.popOutSession).toHaveBeenCalledWith('S1');
    expect(fns.showSessionWindow).toHaveBeenCalledWith('S2');
  });

  it('resume opens the session with the button off meanwhile', async () => {
    addSession('S1', { open: false });
    const button = document.createElement('button');
    resumeTilePane('S1', button);
    expect(button.disabled).toBe(true);
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(fns.openSession).toHaveBeenCalledTimes(1);
    resumeTilePane('S1');
    await vi.waitFor(() => expect(fns.openSession).toHaveBeenCalledTimes(2));
  });

  it('resume says in the log when the session cannot be opened, and does nothing for an unknown one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fns.openSession.mockRejectedValue(new Error('no cli'));
    addSession('S1', { open: false });
    const button = document.createElement('button');
    resumeTilePane('S1', button);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(warn).toHaveBeenNthCalledWith(1, expect.stringContaining('S1'), expect.anything());
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    resumeTilePane('Nobody', button);
    expect(button.disabled).toBe(false);
    warn.mockRestore();
  });

  it('Resume in a stopped pane resumes its session', async () => {
    addSession('S1', { open: false, running: false });
    const made = pane('S1');
    tileState.panes.set('S1', made);
    fillTilePane('S1');
    part(made, '.tile-resume-btn').click();
    await vi.waitFor(() => expect(fns.openSession).toHaveBeenCalledTimes(1));
  });
});
