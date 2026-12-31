// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Typed twin of the classic utils.js (testing/classic/utils.js): the same functions, with the same results.
// ICONS (icons.js) and SessionConfig (session-config.js) are the modules
// themselves: ./icons and shared's session-config.
import * as SessionConfig from '../../../shared/src/session-config';
import { textIfAny } from '../../common/unknown-values';
import { ICONS } from './icons';

/** One choice of a session dialog's select. */
export interface ChoiceOption {
  value: string | null;
  label: string;
  desc?: string;
}

type IconDraw = (size: number, cls: string) => string;

interface SessionConfigGlobal {
  PERMISSION_MODES: ChoiceOption[];
  CODEX_SANDBOX_MODES: ChoiceOption[];
  CODEX_APPROVAL_POLICIES: ChoiceOption[];
}

const icons = (): Record<string, IconDraw> & { claude: IconDraw } => ICONS;

const sessionConfig = (): SessionConfigGlobal => SessionConfig;

/**
 * Shorten a project path for display: its last two segments.
 * Splits on both separators (a Windows cwd is backslash-separated).
 */
export function shortProjectPath(projectPath: string | null | undefined): string {
  if (!projectPath) return '';
  return projectPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
}

// Session dialogs, schedules and global settings share the same CLI choices.
export const permissionModes = (): ChoiceOption[] => sessionConfig().PERMISSION_MODES;
export const codexSandboxModes = (): ChoiceOption[] => sessionConfig().CODEX_SANDBOX_MODES;
export const codexApprovalPolicies = (): ChoiceOption[] => sessionConfig().CODEX_APPROVAL_POLICIES;

// --- CLIs ---
export interface CliInfo {
  label: string;
  canFork: boolean;
}

// The CLIs a session can run, in the order every list shows them.
export const CLIS: Record<string, CliInfo> = {
  claude: { label: 'Claude', canFork: true },
  codex: { label: 'Codex', canFork: true },
  // Forking goes through OpenCode's service, which Axiboard does not use yet.
  opencode: { label: 'OpenCode', canFork: false },
};
export const LAUNCH_CLIS: readonly string[] = Object.keys(CLIS);

// The CLIs switched off in Settings › CLI Agents: kept here so that a menu can be built without waiting.
let offClis: ReadonlySet<string> = new Set();

/** The CLIs a menu offers: the switched-on ones, Claude alone when there is none (as the New session popover). */
export function menuClis(): readonly string[] {
  const on = LAUNCH_CLIS.filter((cli) => !offClis.has(cli));
  return on.length ? on : ['claude'];
}

/** Read the switches, now and each time one moves. A read that fails keeps the ones there are. */
export function followMenuClis(): void {
  const read = (): void => {
    window.api
      .getHarnesses()
      .then((list) => {
        offClis = new Set(list.filter((cli) => !cli.enabled).map((cli) => cli.id));
      })
      .catch(() => {});
  };
  read();
  window.api.onHarnessesChanged(read);
}

/** A CLI's name. Rows from before the runtime column existed are Claude's. */
export function harnessLabel(id?: string | null): string {
  return CLIS[id || 'claude']?.label || String(id);
}

/** A CLI's mark; Claude's for anything unknown, as the lists always did. */
export function harnessIcon(id?: string | null, size = 14, cls = ''): string {
  const all = icons();
  const key = String(id);
  const draw = CLIS[key] && all[key] ? all[key] : all.claude;
  return draw(size, cls);
}

/** The class that colours a CLI's mark in menus and popovers (Claude's carries its own colour). */
export function cliIconClass(id?: string | null): string {
  return id && id !== 'claude' ? `${id}-icon` : '';
}

export function cliCanFork(id?: string | null): boolean {
  return CLIS[id || 'claude']?.canFork !== false;
}
// --- end CLIs ---

// Mirror Claude CLI's project-folder naming. Must stay in sync with
// encode-project-path.js (main process). Reverse-engineered from claude CLI 2.1.126.
export function encodeProjectPath(projectPath: string): string {
  const sanitized = projectPath.replace(/[^a-zA-Z0-9]/g, '-');
  if (sanitized.length <= 200) return sanitized;
  let h = 0;
  for (let i = 0; i < projectPath.length; i++) {
    h = ((h << 5) - h + projectPath.charCodeAt(i)) | 0;
  }
  return sanitized.slice(0, 200) + '-' + Math.abs(h).toString(36);
}

/** `text` with a blank for each XML or HTML tag in it (<command>, </message>, <system-reminder>). */
function withoutTags(text: string): string {
  // A tag ends with `>`: nothing is looked for after the last one, where each `<a ` would be read to the very end.
  const end = text.lastIndexOf('>') + 1;
  return text.slice(0, end).replace(/<\/?[a-zA-Z][a-zA-Z0-9_-]*(?:\/?>|\s[^>]*>)/g, ' ') + text.slice(end);
}

export function cleanDisplayName<T extends string | null | undefined>(name: T): T | string;
export function cleanDisplayName(name: string | null | undefined): string | null | undefined {
  if (!name) return name;
  let out = name;
  const prefix = 'Implement the following plan:';
  if (out.startsWith(prefix)) out = out.slice(prefix.length).trim();
  out = withoutTags(out);
  // Collapse multiple spaces and trim
  out = out.replace(/\s+/g, ' ').trim();
  return out;
}

export function formatDate(date: Date): string {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function escapeHtml(str: string | number | null | undefined): string {
  const div = document.createElement('div');
  div.textContent = String(str ?? '');
  return div.innerHTML;
}

// escapeHtml() leaves quotes alone; use this for values inside quoted attributes.
export function escapeAttr(str: unknown): string {
  return textIfAny(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function shellEscape(path: string): string {
  return "'" + path.replace(/'/g, "'\\''") + "'";
}

/** A session's `modified` as `new Date` reads it: null is the epoch, none at all an invalid date. */
export const timeOf = (modified: string | null | undefined): Date => new Date(modified === null ? 0 : String(modified));
