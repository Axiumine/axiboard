// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "new session" popover of a folder's + button (the former dialogs.js,
// showNewSessionPopover): one pair of rows per enabled CLI (launch with the
// folder's defaults, or configure first) and a Terminal row. React, portalled
// to the end of the body of the window the user is in (ui/overlay-target.ts: the
// detached sidebar's when they last pressed there), marked data-react-owned so
// views/sidebar/two-windows.ts leaves it where React put it: a click outside closes it.
import { createPortal } from 'react-dom';
import { launchNewSession } from '../../app/shell/open-session';
import { mountIsland, unmountIsland } from '../../app/mount';
import { overlayTarget } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { escapeHtml, harnessIcon } from '../../ui/utils';
import { ICONS } from '../../ui/icons';
import { claudeAccounts, severalAccounts } from '../../state/claude-accounts';
import { openNewAccountDialog } from '../claude-account/ClaudeDirPicker';
import { showNewSessionDialog } from './dialogs';
import type { LaunchProject } from './session-launch';
import { launchTerminalSession, resolveDefaultSessionOptions } from './session-launch';
import { withReveal } from '../sidebar/reveal';
import { nodeOf } from '../../ui/event-target';
import { maybe } from '../../../common/maybe';

/** One CLI of window.api.getHarnesses(). */
interface Harness {
  id: string;
  label: string;
  enabled?: boolean;
}

const terminalIcon = (size: number, cls: string): string => ICONS.terminal(size, cls);

interface PopoverOption {
  key: string;
  html: string;
  className: string;
  onClick: () => void;
}

/** The popover's rows (the HTML of each, its icon then its label, as the legacy rows had). */
function NewSessionPopover({ options, popoverRef }: Readonly<{ options: PopoverOption[]; popoverRef: (el: HTMLDivElement | null) => void }>) {
  return (
    <div ref={popoverRef} className="new-session-popover" data-react-owned="">
      {options.map((o) => (
        <button key={o.key} className={'popover-option ' + o.className} onClick={o.onClick} dangerouslySetInnerHTML={{ __html: o.html }} />
      ))}
    </div>
  );
}

/** The React root of the popover open now. */
let openRoot: Element | null = null;

/** Closes the popover, when one is open. */
export function closeNewSessionPopover(): void {
  if (openRoot) unmountIsland(openRoot, { sync: true });
  openRoot = null;
}

type Start = (claudeConfigDir?: string) => Promise<void>;

/** With more than one Claude account, a row for each (views/projects/menus-items.ts has them for a project). */
function accountOptions(label: string, icon: string, start: Start, close: () => void): PopoverOption[] {
  const options: PopoverOption[] = [];
  for (const account of claudeAccounts.get()) {
    options.push({
      key: `claude-account-${account.id}`,
      className: 'popover-option-claude',
      html: `${icon} ${escapeHtml(label)} <span class="popover-option-account">${escapeHtml(account.label)}</span>`,
      onClick: () => {
        close();
        void start(account.id);
      },
    });
  }
  options.push({
    key: 'claude-new-account',
    html: `${icon} ${escapeHtml(label)}, new account…`,
    className: 'popover-option-claude',
    onClick: () => {
      close();
      openNewAccountDialog((id) => {
        void start(id);
      });
    },
  });
  return options;
}

/** A CLI's rows: launch with the folder's defaults (under each account), or configure first. */
function harnessOptions(project: LaunchProject, h: Harness, close: () => void): PopoverOption[] {
  const icon = harnessIcon(h.id, 16, `popover-option-icon ${h.id}-icon`);
  const start = async (claudeConfigDir?: string): Promise<void> => {
    const options = await resolveDefaultSessionOptions(project);
    options.runtime = h.id;
    if (claudeConfigDir) options.claudeConfigDir = claudeConfigDir;
    void launchNewSession(project, options);
  };
  return [
    {
      key: `${h.id}-launch`,
      html: `${icon} ${escapeHtml(h.label)}`,
      className: 'popover-option-' + h.id,
      onClick: () => {
        close();
        void start();
      },
    },
    ...(h.id === 'claude' && severalAccounts() ? accountOptions(h.label, icon, start, close) : []),
    {
      key: `${h.id}-configure`,
      html: `${icon} ${escapeHtml(h.label)} (Configure...)`,
      className: 'popover-option-' + h.id,
      onClick: () => {
        close();
        void showNewSessionDialog(project, h.id);
      },
    },
  ];
}

/**
 * One pair of rows per CLI, built from what main reports rather than
 * hardcoded, so a CLI added later appears without a change here. Switching
 * one off in settings is what takes it out of the list. Then the Terminal row.
 */
function popoverOptions(project: LaunchProject, harnesses: Harness[], close: () => void): PopoverOption[] {
  const terminal: PopoverOption = {
    key: 'terminal',
    html: terminalIcon(16, 'popover-option-icon terminal-icon') + ' Terminal',
    className: 'popover-option-terminal',
    // As the page's global did (island.ts): from the detached sidebar, the main window comes forward first.
    onClick: () => {
      close();
      void withReveal('launchTerminalSession', launchTerminalSession)(project);
    },
  };
  return [...harnesses.flatMap((h) => harnessOptions(project, h, close)), terminal];
}

/** Where it goes: measured once drawn (the ref is set when it is in the page), as the legacy popover was. */
function position(el: HTMLDivElement, anchorEl: HTMLElement): void {
  const rect = anchorEl.getBoundingClientRect();
  const popoverHeight = el.offsetHeight;
  const view = el.ownerDocument.defaultView || window;
  if (rect.bottom + 4 + popoverHeight > view.innerHeight) {
    el.style.top = `${rect.top - popoverHeight - 4}px`;
  } else {
    el.style.top = `${rect.bottom + 4}px`;
  }
  el.style.left = `${Math.max(0, Math.min(rect.left, view.innerWidth - el.offsetWidth - 8))}px`;
}

/** Close on click outside (in either window). */
function closeOnOutside(popover: () => HTMLDivElement | null, anchorEl: HTMLElement, close: () => void): void {
  let stopOutside: (() => void) | null = null;
  function onClickOutside(e: MouseEvent): void {
    if (!popover()?.contains(nodeOf(e.target)) && e.target !== anchorEl) {
      close();
      stopOutside?.();
    }
  }
  setTimeout(() => {
    stopOutside = listenOnBothWindows('document', 'mousedown', onClickOutside);
  }, 0);
}

export function showNewSessionPopover(project: LaunchProject, anchorEl: HTMLElement): void {
  // Remove any existing popover
  closeNewSessionPopover();
  // Its React root is an element of its own, never in the page: the popover is portalled to the end of the body.
  const root = document.createElement('div');
  openRoot = root;
  // The window it opens in, as the legacy popover's append was routed (a menu goes where the user last pressed).
  const target = overlayTarget('menu');
  let popover: HTMLDivElement | null = null;
  const close = (): void => {
    if (openRoot === root) closeNewSessionPopover();
  };

  function render(harnesses: Harness[]): void {
    const options = popoverOptions(project, harnesses, close);
    const placed = (el: HTMLDivElement | null): void => {
      if (el) {
        popover = el;
        position(el, anchorEl);
      }
    };
    mountIsland(root, createPortal(<NewSessionPopover options={options} popoverRef={placed} />, target.body), { sync: true });
  }

  // Claude alone until main answers, so the popover never renders empty.
  render([{ id: 'claude', label: 'Claude' }]);
  window.api
    .getHarnesses()
    .then((list) => {
      // Every switched-on CLI is offered. Whether its binary is actually
      // installed is not something the main process can tell — sessions run
      // through a login shell with a different PATH — so launching is what
      // finds out, and the shell's own error lands in the terminal.
      const usable = (maybe(list) || []).filter((h) => h.enabled);
      if (openRoot === root && usable.length) render(usable);
    })
    .catch(() => {});

  closeOnOutside(() => popover, anchorEl, close);
}
