// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "new session" popover of a folder's + button (the former dialogs.js,
// showNewSessionPopover): one pair of rows per enabled CLI (launch with the
// folder's defaults, or configure first), one per CLI the user added and a Terminal row. React, portalled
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
import { otherClis } from '../../state/other-clis';
import { openNewAccountDialog } from '../claude-account/ClaudeDirPicker';
import { showNewSessionDialog } from './dialogs';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { CATALOG_WORDS } from '../../../../shared/src/agents-catalog-list';
import { CLI_NAMES } from '../agent-profiles/agent-look';
import { agentMenuIcon } from '../agent-profiles/agent-menu';
import { openCatalog } from '../agent-profiles/catalog-actions';
import { defaultFirst, readDefaultAgent, readStartableAgents } from '../agent-profiles/agent-start';
import type { LaunchProject } from './session-launch';
import { launchTerminalSession, resolveDefaultSessionOptions } from './session-launch';
import { readFolderSettings, startWords, type FolderSettings } from './last-permissions';
import { withReveal } from '../sidebar/reveal';
import { nodeOf } from '../../ui/event-target';
import { maybe } from '../../../common/maybe';
import { START_ONLY } from '../../../common/other-clis';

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
  /** A title over the rows that follow it; a row without one of these two is a button. */
  head?: boolean;
  /** A row of a button; a title or a rule has none. */
  onClick?: () => void;
}

/** How many agents the popover lists before "All agents…". */
const MOST_AGENTS = 5;

/** The popover's rows (the HTML of each, its icon then its label, as the legacy rows had). */
function NewSessionPopover({ options, popoverRef }: Readonly<{ options: PopoverOption[]; popoverRef: (el: HTMLDivElement | null) => void }>) {
  return (
    <div ref={popoverRef} className="new-session-popover" data-react-owned="">
      {options.map((o) => (o.head ? <div key={o.key} className={o.className} dangerouslySetInnerHTML={{ __html: o.html }} /> : <button key={o.key} className={'popover-option ' + o.className} onClick={o.onClick} dangerouslySetInnerHTML={{ __html: o.html }} />))}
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

/** What a row says after its name, when there is something to say. */
const aside = (...words: string[]): string => {
  const said = words.filter(Boolean).join(' · ');
  return said && ` <span class="popover-option-account">${escapeHtml(said)}</span>`;
};

/** How the rows of a CLI look: its name, its icon and the permissions it starts with. */
interface Face {
  label: string;
  icon: string;
  mode: string;
}

/** With more than one Claude account, a row for each (views/projects/menus-items.ts has them for a project). */
function accountOptions({ label, icon, mode }: Face, start: Start, close: () => void): PopoverOption[] {
  const options: PopoverOption[] = [];
  for (const account of claudeAccounts.get()) {
    options.push({
      key: `claude-account-${account.id}`,
      className: 'popover-option-claude',
      html: `${icon} ${escapeHtml(label)}${aside(account.label, mode)}`,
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

/** A CLI's rows: launch with the folder's defaults (under each account), which say the permissions, or configure first. */
function harnessOptions(project: LaunchProject, h: Harness, mode: string, close: () => void): PopoverOption[] {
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
      html: `${icon} ${escapeHtml(h.label)}${aside(mode)}`,
      className: 'popover-option-' + h.id,
      onClick: () => {
        close();
        void start();
      },
    },
    ...(h.id === 'claude' && severalAccounts() ? accountOptions({ label: h.label, icon, mode }, start, close) : []),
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
 * The agents that can start a session, the default of the track or project first; each opens the dialog with it, and
 * "All agents…" the dialog with none picked, whose list has them all. Then the way to the catalog.
 */
function agentOptions(project: LaunchProject, agents: readonly AgentProfileRow[], close: () => void): PopoverOption[] {
  if (!agents.length) return [];
  const open = (agent: AgentProfileRow, agentId = agent.id): void => {
    close();
    void showNewSessionDialog(project, agent.cli, { agentId });
  };
  const rows = agents.slice(0, MOST_AGENTS).map((agent) => ({
    key: `agent-${agent.id}`,
    className: 'popover-option-agent',
    html: `${agentMenuIcon(agent, 16)} ${escapeHtml(agent.name)} <span class="popover-option-account">${escapeHtml(CLI_NAMES[agent.cli].replace(' Code', ''))}</span>`,
    onClick: () => open(agent),
  }));
  const [first] = agents;
  const all = first && agents.length > MOST_AGENTS ? [{ key: 'agents-all', className: 'popover-option-agent', html: 'All agents…', onClick: () => open(first, '') }] : [];
  const catalog: PopoverOption = {
    key: 'agents-catalog',
    className: 'popover-option-agent',
    html: CATALOG_WORDS.fromCatalog,
    onClick: () => {
      close();
      openCatalog();
    },
  };
  const head: PopoverOption = { key: 'agents-head', head: true, className: 'popover-head', html: 'With an agent' };
  return [head, ...rows, ...all, catalog];
}

/**
 * Every switched-on CLI. Whether its binary is actually installed is not something the main process can tell — sessions
 * run through a login shell with a different PATH — so launching is what finds out, and the shell's own error lands in
 * the terminal.
 */
async function switchedOn(): Promise<Harness[]> {
  const list = await window.api.getHarnesses();
  return (maybe(list) || []).filter((h) => h.enabled);
}

/** The agents to offer in `project`, its default first. */
async function popoverAgents(project: LaunchProject): Promise<AgentProfileRow[]> {
  const [agents, byDefault] = await Promise.all([readStartableAgents(), readDefaultAgent(project.projectId, project.trackId)]);
  return defaultFirst(agents, byDefault);
}

/** The rows of terminals: each CLI the user added, which Axiboard only starts, then the user's own shell. */
function terminalRows(project: LaunchProject, close: () => void): PopoverOption[] {
  const row = (key: string, text: string, place: LaunchProject): PopoverOption => ({
    key,
    html: `${terminalIcon(16, 'popover-option-icon terminal-icon')} ${text}`,
    className: 'popover-option-terminal',
    // As the page's global did (island.ts): from the detached sidebar, the main window comes forward first.
    onClick: () => {
      close();
      void withReveal('launchTerminalSession', launchTerminalSession)(place);
    },
  });
  const others = otherClis.get().map(({ id, name }) => row(`other-cli-${id}`, `${escapeHtml(name)} <span class="popover-option-account">${START_ONLY}</span>`, { ...project, otherCli: { id, name } }));
  return [...others, row('terminal', 'Terminal', project)];
}

/**
 * One pair of rows per CLI, built from what main reports rather than
 * hardcoded, so a CLI added later appears without a change here. Switching
 * one off in settings is what takes it out of the list. Then the terminals.
 */
function popoverOptions(project: LaunchProject, harnesses: Harness[], folder: FolderSettings, close: () => void): PopoverOption[] {
  return [...harnesses.flatMap((h) => harnessOptions(project, h, startWords(h.id, folder), close)), ...terminalRows(project, close)];
}

/** Whether it goes above its button: decided at its first drawing, and kept. */
function isAbove(el: HTMLDivElement, anchorEl: HTMLElement): boolean {
  const view = el.ownerDocument.defaultView || window;
  return anchorEl.getBoundingClientRect().bottom + 4 + el.offsetHeight > view.innerHeight;
}

/** Where it goes: measured once drawn (the ref is set when it is in the page), as the legacy popover was. */
function position(el: HTMLDivElement, anchorEl: HTMLElement, above: boolean): void {
  const rect = anchorEl.getBoundingClientRect();
  const view = el.ownerDocument.defaultView || window;
  el.style.top = above ? `${rect.top - el.offsetHeight - 4}px` : `${rect.bottom + 4}px`;
  // What grew past the window's end is scrolled to, and no row moves under the pointer.
  if (!above && rect.bottom + 4 + el.offsetHeight > view.innerHeight) {
    el.style.maxHeight = `${view.innerHeight - rect.bottom - 8}px`;
    el.style.overflowY = 'auto';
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

/** The rows with the agents', which are added at the end away from the button: under the others, or over them. */
function withAgents(own: PopoverOption[], added: PopoverOption[], above: boolean | null): PopoverOption[] {
  if (!added.length) return own;
  const rule: PopoverOption = { key: 'agents-end', head: true, className: 'popover-sep', html: '' };
  return above ? [...added, rule, ...own] : [...own, rule, ...added];
}

/** Where the popover is. `ref` is a new one at each drawing, so that it is placed again with the rows it has then. */
function placement(anchorEl: HTMLElement) {
  const at = {
    popover: null as HTMLDivElement | null,
    above: null as boolean | null,
    ref:
      () =>
      (el: HTMLDivElement | null): void => {
        if (!el) return;
        at.popover = el;
        at.above ??= isAbove(el, anchorEl);
        position(el, anchorEl, at.above);
      },
  };
  return at;
}

export function showNewSessionPopover(project: LaunchProject, anchorEl: HTMLElement): void {
  // Remove any existing popover
  closeNewSessionPopover();
  // Its React root is an element of its own, never in the page: the popover is portalled to the end of the body.
  const root = document.createElement('div');
  openRoot = root;
  // The window it opens in, as the legacy popover's append was routed (a menu goes where the user last pressed).
  const target = overlayTarget('menu');
  const at = placement(anchorEl);
  const close = (): void => {
    if (openRoot === root) closeNewSessionPopover();
  };

  // Claude alone until main answers, so the popover never renders empty. The agents are read later (withAgents), and the
  // permissions of each CLI, which go in its row: no row moves under the pointer.
  let harnesses: Harness[] = [{ id: 'claude', label: 'Claude' }];
  let agents: AgentProfileRow[] = [];
  let folder: FolderSettings = { effective: {}, own: {} };
  function render(): void {
    const options = withAgents(popoverOptions(project, harnesses, folder, close), agentOptions(project, agents, close), at.above);
    mountIsland(root, createPortal(<NewSessionPopover options={options} popoverRef={at.ref()} />, target.body), { sync: true });
  }

  /** Puts in the rows what was read, unless the popover closed meanwhile; what cannot be read leaves them as they are. */
  const put = <T,>(reading: Promise<T>, keep: (found: T) => void): void => {
    void reading.then(
      (found) => {
        if (openRoot !== root) return;
        keep(found);
        render();
      },
      () => {},
    );
  };

  render();
  put(switchedOn(), (found) => {
    if (found.length) harnesses = found;
  });
  put(readFolderSettings(project.projectPath), (found) => {
    folder = found;
  });
  put(popoverAgents(project), (found) => {
    agents = found;
  });
  closeOnOutside(() => at.popover, anchorEl, close);
}
