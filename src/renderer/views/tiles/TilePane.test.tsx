// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A split pane's content: the header drawn before and after a paint, the stopped body with Resume, the handlers of every
// press, and the terminal the body takes and gives back.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../terminal/terminal-manager', () => ({ fitAndScroll: vi.fn() }));

import { openSessions } from '../../app/shell/state';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { claimTilePaneTerminal, mountTilePane, releaseTilePaneTerminal, renderTilePane, tilePaneModel, unmountTilePane } from './TilePane';
import type { TilePaneConfig, TilePaneHandlers, TilePanePaint } from './TilePane';
import { instance } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const NAMES = ['commands', 'improve', 'files', 'window', 'split', 'max', 'remove', 'stop', 'more', 'ask'] as const;
const icon = (name: (typeof NAMES)[number]): string => `<i data-icon="${name}"></i>`;
const icons: TilePaneConfig['icons'] = {
  commands: icon('commands'),
  improve: icon('improve'),
  files: icon('files'),
  window: icon('window'),
  split: icon('split'),
  max: icon('max'),
  remove: icon('remove'),
  stop: icon('stop'),
  more: icon('more'),
  ask: icon('ask'),
};

function handlers(): TilePaneHandlers {
  return {
    commands: vi.fn(),
    improve: vi.fn(),
    files: vi.fn(),
    window: vi.fn(),
    split: vi.fn(),
    max: vi.fn(),
    remove: vi.fn(),
    stop: vi.fn(),
    more: vi.fn(),
    ask: vi.fn(),
    resume: vi.fn(),
    headerClick: vi.fn(),
    headerDoubleClick: vi.fn(),
    headerContextMenu: vi.fn(),
  };
}
const paint = (extra: Partial<TilePanePaint> = {}): TilePanePaint => ({
  dot: 'running',
  running: true,
  label: 'Running',
  statusTitle: '',
  id: '0123456789abcdef',
  ide: true,
  commands: true,
  improve: true,
  window: true,
  split: true,
  stop: true,
  windowOpen: false,
  filesOpen: false,
  zoomed: false,
  ...extra,
});
function made(config: Partial<TilePaneConfig> = {}): { pane: HTMLElement; on: TilePaneHandlers } {
  const on = handlers();
  const pane = document.createElement('div');
  document.body.append(pane);
  mountTilePane(pane, { icons, filesHidden: false, handlers: on, ...config });
  return { pane, on };
}
const part = (pane: Element, selector: string): HTMLElement => {
  const found = pane.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};

/** What a painted split pane reads of the session's agent: a pane asks for the note of a session back from Later. */
const agentApi = { getAgentResumeNote: vi.fn(() => Promise.resolve(null)), dismissAgentResumeNote: vi.fn(() => Promise.resolve()) };

beforeEach(() => {
  document.body.replaceChildren();
  openSessions.clear();
  window.api = partly<typeof window.api>(agentApi as unknown as Partial<typeof window.api>);
});
afterEach(() => {
  openSessions.clear();
});

describe('the header', () => {
  it('before a paint it has no id, no state, and the buttons the pane always has', () => {
    const { pane } = made();
    expect(part(pane, '.tile-pane-dot').className).toContain('stopped');
    expect(part(pane, '.tile-pane-id').children).toHaveLength(0);
    expect(part(pane, '.tile-pane-status').textContent).toBe('');
    expect(part(pane, '.tile-pane-ide').hidden).toBe(false);
    expect(part(pane, '.tile-btn-window').title).toBe('Open in new window');
    expect(part(pane, '.tile-btn-commands').hidden).toBe(false);
    expect(part(pane, '.tile-btn-files').getAttribute('aria-pressed')).toBeNull();
    expect(part(pane, '.tile-btn-max').className).not.toContain('active');
    expect(part(pane, '.tile-btn-more').innerHTML).toContain('data-icon="more"');
  });

  it('after a paint it says the id in two parts, the state and what the session has', () => {
    const { pane } = made();
    renderTilePane(pane, { name: 'My session', painted: paint({ dot: 'busy', label: 'Running · IDE off', statusTitle: 'Why', filesOpen: true, zoomed: true, windowOpen: true }) });
    expect(part(pane, '.tile-pane-name').textContent).toBe('My session');
    expect(part(pane, '.tile-pane-dot').className).toContain('busy');
    expect([part(pane, '.tile-pane-id-head').textContent, part(pane, '.tile-pane-id-tail').textContent]).toEqual(['01234567', '89abcdef']);
    expect(part(pane, '.tile-pane-id').title).toBe('0123456789abcdef');
    expect(part(pane, '.tile-pane-status').title).toBe('Why');
    expect(part(pane, '.tile-pane-status').className).toContain('running');
    expect(part(pane, '.tile-btn-files').className).toContain('active');
    expect(part(pane, '.tile-btn-files').getAttribute('aria-pressed')).toBe('true');
    expect(part(pane, '.tile-btn-max').className).toContain('active');
    expect(part(pane, '.tile-btn-window').title).toBe('Show window');
  });

  it('hides the buttons the session does not have, and the files button when the pane has none', () => {
    const { pane } = made({ filesHidden: true });
    renderTilePane(pane, { painted: paint({ running: false, ide: false, commands: false, improve: false, window: false, split: false, stop: false }) });
    const hidden = ['commands', 'improve', 'window', 'split', 'stop', 'files'].map((name) => part(pane, `.tile-btn-${name}`).hidden);
    expect(hidden).toEqual([true, true, true, true, true, true]);
    expect(part(pane, '.tile-pane-ide').hidden).toBe(true);
    expect(part(pane, '.tile-pane-status').className).toContain('stopped');
  });

  it('every button calls its handler with itself, without the header hearing the press', () => {
    const { pane, on } = made();
    for (const name of NAMES) {
      const button = instance(part(pane, `.tile-btn-${name}`), HTMLButtonElement);
      fireEvent.click(button);
      expect(on[name]).toHaveBeenCalledWith(button);
    }
    expect(on.headerClick).not.toHaveBeenCalled();
  });

  it('the header hears its click, double click and context menu', () => {
    const { pane, on } = made();
    const header = part(pane, '.tile-pane-header');
    fireEvent.click(header);
    fireEvent.doubleClick(header);
    fireEvent.contextMenu(header);
    for (const heard of [on.headerClick, on.headerDoubleClick, on.headerContextMenu]) expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('the body', () => {
  it('says Stopped with Resume for a pane with no terminal, and nothing once it has one', () => {
    const { pane, on } = made();
    renderTilePane(pane, { stopped: true });
    expect(part(pane, '.tile-pane-state').textContent).toBe('');
    renderTilePane(pane, { painted: paint({ running: false }) });
    expect(part(pane, '.tile-pane-state').textContent).toBe('Stopped');
    renderTilePane(pane, { painted: paint() });
    expect(part(pane, '.tile-pane-state').textContent).toBe('Running');
    const resume = instance(part(pane, '.tile-resume-btn'), HTMLButtonElement);
    fireEvent.click(resume);
    expect(on.resume).toHaveBeenCalledWith(resume);
    renderTilePane(pane, { stopped: false });
    expect(pane.querySelector('.tile-pane-stopped')).toBeNull();
  });
});

describe("the pane's model and its terminal", () => {
  it('is patched by each render, and ends with the content', () => {
    const { pane } = made();
    expect(tilePaneModel(pane)).toEqual({ name: '', stopped: false, painted: null });
    expect(renderTilePane(pane, { name: 'N' })).toBe(true);
    expect(tilePaneModel(pane)?.name).toBe('N');
    unmountTilePane(pane);
    expect(tilePaneModel(pane)).toBeNull();
    expect(renderTilePane(pane, { name: 'M' })).toBe(false);
    expect(claimTilePaneTerminal(pane, 'S1')).toBe(false);
    expect(renderTilePane(document.createElement('div'), {})).toBe(false);
  });

  it('the body takes the terminal of a session where it is, and gives it back to where it is told', () => {
    const { pane } = made();
    const home = document.createElement('div');
    const element = document.createElement('div');
    element.className = 'terminal-container';
    home.append(element);
    document.body.append(home);
    openSessions.set('S1', partly<TerminalEntry>({ element }));
    expect(releaseTilePaneTerminal(pane, home)).toBe(false);
    expect(claimTilePaneTerminal(pane, 'S1')).toBe(true);
    expect(element.parentElement).toBe(part(pane, '.tile-pane-body'));
    expect(releaseTilePaneTerminal(pane, home)).toBe(true);
    expect(element.parentElement).toBe(home);
    expect(releaseTilePaneTerminal(pane, home)).toBe(false);
  });

  it('gives back a terminal that was put in the body by other code', () => {
    const { pane } = made();
    const home = document.createElement('div');
    const element = document.createElement('div');
    element.className = 'terminal-container';
    part(pane, '.tile-pane-body').append(element);
    expect(releaseTilePaneTerminal(pane, home)).toBe(true);
    expect(element.parentElement).toBe(home);
  });

  it('a pane that has no body has nothing to give back', () => {
    expect(releaseTilePaneTerminal(document.createElement('div'), document.body)).toBe(false);
  });
});
