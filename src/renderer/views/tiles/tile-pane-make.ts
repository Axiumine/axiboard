// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pane's `.tile-pane` div, its listeners and its observer (createTilePane). A pane's body is a <TerminalSlot>
// (TilePane.tsx) holding the session's existing terminal through TerminalRegistry (never a new or cloned xterm):
// fillTilePane has it take the terminal (claimTilePaneTerminal) where the classic script moved it, and never out of an
// Overview card (ov-mode); disposeTilePane has it give the terminal back to #terminals. The pane's own ResizeObserver
// fits it, as before (the slot does not).
import type { MouseEvent } from 'react';
import { present } from '../../../common/present';
import { showAskMenu } from '../agent-profiles/ask-session-menu';
import { elementOf } from '../../ui/event-target';
import { ICONS, PICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { mountTilePane } from './TilePane';
import type { TilePaneHandlers, TilePaneIcons } from './TilePane';
import { own, shell } from './tile-own';
import { TILE_ICONS, pressedOn, tileOpen } from './tile-state';
import type { TilePaneActions, TilePaneElement } from './tile-state';

const iconSet = (): Partial<Record<string, (size?: number) => string>> => ICONS;

function listenPane(pane: TilePaneElement, actions: TilePaneActions, paneId: () => string): void {
  const header = (): HTMLElement => present(pane.querySelector<HTMLElement>('.tile-pane-header'), 'pane header');
  // A press in a pane gives it the focus; on the header the terminal keeps the keys.
  // A header that drags its session (the Session tab's) cannot stop the press:
  // that would stop the drag too. Its terminal takes the keys on the click instead.
  pane.addEventListener(
    'mousedown',
    (e) => {
      const target = pressedOn(e.target);
      if (e.button !== 0 || target.closest('button')) return;
      const onHeader = !!target.closest('.tile-pane-header');
      const dragging = onHeader && header().draggable;
      if (onHeader && !dragging) e.preventDefault();
      actions.focus(paneId(), { focusTerminal: onHeader && !dragging });
    },
    true,
  );
  // Typing into a pane's terminal (Tab, a click xterm took first) makes it the one in focus.
  pane.addEventListener('focusin', (e) => {
    if (elementOf(e.target)?.classList.contains('xterm-helper-textarea') && !actions.focused(paneId())) {
      actions.focus(paneId(), { focusTerminal: false });
    }
  });
}

function paneIcons(): TilePaneIcons {
  const icon = (name: string, size: number): string => iconSet()[name]?.(size) ?? '';
  return {
    commands: icon('commands', 13),
    improve: icon('sparkle', 13),
    ask: PICONS.messages(12),
    files: icon('folderSearch', 13),
    window: icon('popOut', 12),
    split: TILE_ICONS.split(12),
    max: TILE_ICONS.maximize(12),
    remove: TILE_ICONS.remove(12),
    stop: '<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>',
    more: TILE_ICONS.more(12),
  };
}

function paneHandlers(pane: TilePaneElement, actions: TilePaneActions, paneId: () => string): TilePaneHandlers {
  // A button that works on the session takes it into focus first, as a click in the pane does.
  const onSession =
    (run: (sid: string, button: HTMLButtonElement) => void) =>
    (button: HTMLButtonElement): void => {
      actions.focus(paneId(), { focusTerminal: false });
      if (actions.focused(paneId())) run(paneId(), button);
    };
  return {
    commands: onSession((_sid, button) => {
      shell.toggleCommands(button);
    }),
    improve: onSession((_sid, button) => {
      shell.improvePrompt(button);
    }),
    ask: onSession((sid, button) => {
      showAskMenu(sid, button);
    }),
    files: onSession(() => {
      shell.browseFiles();
      own.paintTilePaneState(pane, paneId(), present(pane.querySelector('.tile-btn-max'), 'Maximize button').classList.contains('active'));
    }),
    window: () => own.popOutTilePane(paneId()),
    split: (button) => {
      // What the split starts (session-split.ts splitKindItems), or straight away without that menu.
      const items = typeof actions.splitMenu === 'function' ? actions.splitMenu(paneId()) : null;
      if (items?.length) showContextMenu(items, { anchor: button });
      else actions.split(paneId());
    },
    max: () => actions.maximize(paneId()),
    remove: () => actions.remove(paneId()),
    stop: () => {
      own.runTileAction('Stop', () => shell.stopSession(paneId()));
    },
    more: (button) => showContextMenu(actions.menu(paneId()), { anchor: button }),
    resume: (button) => own.resumeTilePane(paneId(), button),
    headerClick: (e: MouseEvent<HTMLElement>) => {
      if (!e.currentTarget.draggable || e.button !== 0 || pressedOn(e.target).closest('button')) return;
      actions.focus(paneId(), { focusTerminal: true });
    },
    headerDoubleClick: (e: MouseEvent<HTMLElement>) => {
      if (!pressedOn(e.target).closest('button')) actions.maximize(paneId());
    },
    headerContextMenu: (e: MouseEvent<HTMLElement>) => {
      e.preventDefault();
      showContextMenu(actions.menu(paneId()), { x: e.clientX, y: e.clientY });
    },
  };
}

/** One fit per frame for the pane's terminal, whatever resized it. */
function fitOnResize(pane: TilePaneElement, paneId: () => string): void {
  const body = present(pane.querySelector<HTMLElement>('.tile-pane-body'), 'pane body');
  let frame = 0;
  pane.tileResize = new ResizeObserver((records) => {
    const box = records.at(-1)?.contentRect;
    if (!box || box.width <= 0 || box.height <= 0 || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const entry = tileOpen().get(paneId());
      if (!entry?.element.isConnected || entry.element.parentNode !== body) return;
      try {
        shell.fitKeepingBottom(entry);
      } catch {
        /* a terminal that cannot be fitted now is fitted at the next resize */
      }
    });
  });
  pane.tileResize.observe(body);
}

/**
 * A pane for session `id`: its header over a body that takes the session's
 * terminal container and fits it once per frame, whatever resized it. The
 * header is the session's own, as #terminal-header is for a session shown
 * alone: dot, name, id, its state in words and IDE Emulation, then buttons that
 * are always there: Commands and Improve prompt (in a project's Sessions tab
 * they are in the tab's bar instead, sessions-tab.js), Browse files (with
 * actions.files), Open in new window, Split, Maximize, Remove from split, Stop
 * and ⋯ last. Which of them show follows the session (paintTilePaneState).
 *
 * `actions` says what the header and the presses do: split, maximize and
 * remove (id), menu (id: the items of ⋯ and of the right click), focus (id, {
 * focusTerminal }: true when it did) and focused (id: whether it has the focus
 * already). Each gets the pane's id as it is then (a re-keyed pane keeps its
 * element). The Session tab's panes, and the Session Overview's docked ones
 * (session-overview-dock.js).
 *
 * The pane div and its listeners (a press, the focus moving into it, the
 * resize observer) are made here; its content, the header and the body, is
 * React (TilePane.tsx), mounted into the div before this returns.
 */
export function createTilePane(id: string, actions: TilePaneActions): TilePaneElement {
  const pane = document.createElement('div') as TilePaneElement;
  pane.className = 'tile-pane';
  pane.dataset.sessionId = id;
  const paneId = (): string => String(pane.dataset.sessionId);
  listenPane(pane, actions, paneId);
  mountTilePane(pane, { icons: paneIcons(), filesHidden: !actions.files, handlers: paneHandlers(pane, actions, paneId) });
  fitOnResize(pane, paneId);
  return pane;
}
