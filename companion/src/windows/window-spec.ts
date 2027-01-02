// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PROJECT_TABS, type ProjectTab } from '@/projects/tabs';
import { inAppWebUrl } from '@/pulls/model';
import { basename } from '@/worktrees/model';

// What a window of its own shows (WindowRoot), sent to it as JSON. The same
// as the desktop's pop-out windows: one tab of a project, Stats, the Task
// Manager, Notifications, a project's note, a pull request's page on GitHub, a session,
// its Commands panel, and one repository's uncommitted changes. Not the Session tab: a
// session has a window of its own, whatever its project.

export type WindowTab = Exclude<ProjectTab, 'session'>;

export const WINDOW_TABS: readonly WindowTab[] = PROJECT_TABS.map((t) => t.key).filter((key): key is WindowTab => key !== 'session');

/** The screens of a file that a window can show. */
const PAGES = ['file', 'file-diff', 'diff', 'compare-files'] as const;
export type PageKind = (typeof PAGES)[number];
export const isPage = (spec: WindowSpec): spec is Extract<WindowSpec, { params: unknown }> => 'params' in spec;

/** A screen's parameters as an address holds them, without the ones it does not have. */
export const pageParams = (params: Record<string, string | undefined>): Record<string, string> => Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));

export type WindowSpec =
  | { kind: 'project'; projectId: string; tab: WindowTab }
  | { kind: 'note'; projectId: string }
  | { kind: 'stats' }
  | { kind: 'processes' }
  | { kind: 'notifications' }
  | { kind: 'web'; url: string; title: string }
  /** A session, as its own screen shows it. Its title is not here: it changes, and a computer knows a window by its spec. */
  | { kind: 'session'; sessionId: string }
  /** A session's command catalog (CommandsPanel 'window'): a pick types into that session. */
  | { kind: 'commands'; sessionId: string; runtime: string | null; type: string | null; title: string }
  /** A file, or a comparison of two versions of one, as its own screen shows it: `params` are that screen's. */
  | { kind: PageKind; params: Record<string, string> }
  /** One repository's uncommitted changes (the Git Graph's Uncommitted Changes row, in a window of its own). */
  | { kind: 'git-changes'; projectId: string; folder: string };

/** The spec in a window's JSON; null when it is not one this app shows. */
export function parseWindowSpec(json: string | undefined): WindowSpec | null {
  if (!json) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const spec = value as Record<string, unknown>;
  if (spec.kind === 'stats' || spec.kind === 'processes' || spec.kind === 'notifications') return { kind: spec.kind };
  const page = PAGES.find((kind) => kind === spec.kind);
  if (page) {
    const params = spec.params && typeof spec.params === 'object' ? pageParams(spec.params as Record<string, string>) : {};
    // A file by its folder and its path, or by where the computer's Files list it.
    return params.path || params.listed ? { kind: page, params } : null;
  }
  if (spec.kind === 'web') {
    const url = inAppWebUrl(spec.url);
    return url ? { kind: 'web', url, title: typeof spec.title === 'string' ? spec.title.slice(0, 200) : '' } : null;
  }
  if (spec.kind === 'note' && typeof spec.projectId === 'string' && spec.projectId) return { kind: 'note', projectId: spec.projectId };
  if (spec.kind === 'session' && typeof spec.sessionId === 'string' && spec.sessionId) return { kind: 'session', sessionId: spec.sessionId };
  if (spec.kind === 'commands' && typeof spec.sessionId === 'string' && spec.sessionId) {
    const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
    return { kind: 'commands', sessionId: spec.sessionId, runtime: text(spec.runtime, 40) || null, type: text(spec.type, 40) || null, title: text(spec.title, 200) };
  }
  if (spec.kind === 'git-changes' && typeof spec.projectId === 'string' && spec.projectId && typeof spec.folder === 'string' && spec.folder) {
    return { kind: 'git-changes', projectId: spec.projectId, folder: spec.folder };
  }
  if (spec.kind === 'project' && typeof spec.projectId === 'string' && spec.projectId && WINDOW_TABS.includes(spec.tab as WindowTab)) {
    return { kind: 'project', projectId: spec.projectId, tab: spec.tab as WindowTab };
  }
  return null;
}

function fileTitle({ kind, params }: Extract<WindowSpec, { params: unknown }>): string {
  const name = basename(params.path || params.listed) || 'File';
  return kind === 'file' ? name : `Changes · ${name}`;
}

/** A window's title (its caption in DeX, its name in Recents): the project and the tab, "Note", the session, the pull request, or the repository's changes. `name` is the project's or the session's. */
export function windowTitle(spec: WindowSpec, name?: string): string {
  if (spec.kind === 'session') return name || 'Session';
  if (isPage(spec)) return fileTitle(spec);
  if (spec.kind === 'web') return spec.title || 'Pull request';
  if (spec.kind === 'stats') return 'Stats';
  if (spec.kind === 'processes') return 'Task Manager';
  if (spec.kind === 'notifications') return 'Notifications';
  if (spec.kind === 'commands') return spec.title ? `Commands · ${spec.title}` : 'Commands';
  if (spec.kind === 'git-changes') return `Changes · ${basename(spec.folder) || spec.folder}`;
  if (spec.kind === 'note') return name ? `${name} · Note` : 'Note';
  const tab = PROJECT_TABS.find((t) => t.key === spec.tab)?.label ?? spec.tab;
  return name ? `${name} · ${tab}` : tab;
}
