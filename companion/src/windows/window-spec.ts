// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PROJECT_TABS, type ProjectTab } from '@/projects/tabs';
import { inAppWebUrl } from '@/pulls/model';
import { basename } from '@/worktrees/model';

// What a window of its own shows (WindowRoot), sent to it as JSON. The same
// as the desktop's pop-out windows: one tab of a project, Stats, the Task
// Manager, Notifications, the session map, the board of the voice, the sidebar, a project's note, a pull request's page on GitHub, a
// session, its Commands panel, and one repository's uncommitted changes.

export type WindowTab = ProjectTab;

export const WINDOW_TABS: readonly WindowTab[] = PROJECT_TABS.map((t) => t.key);

/** The screens with an address that a window can show: a file, a comparison of two of its versions, one of commits, a file with no name yet. */
const PAGES = ['file', 'file-diff', 'diff', 'compare-files', 'file-at-revision', 'compare', 'compare-diff', 'untitled'] as const;
export type PageKind = (typeof PAGES)[number];
export const isPage = (spec: WindowSpec): spec is Extract<WindowSpec, { params: unknown }> => 'params' in spec;

/** A screen's parameters as an address holds them, without the ones it does not have. */
export const pageParams = (params: Record<string, string | undefined>): Record<string, string> => Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));

/** What a window shows with nothing more to say. */
const ALONE = ['stats', 'processes', 'notifications', 'session-map', 'voice', 'sidebar'] as const;
type Alone = (typeof ALONE)[number];

export type WindowSpec =
  /** `session`: the one its Sessions tab shows. `file`: the one its Files tab opens. */
  | { kind: 'project'; projectId: string; tab: WindowTab; session?: string; file?: { root: string; path: string } }
  | { kind: 'note'; projectId: string }
  | { kind: Alone }
  | { kind: 'web'; url: string; title: string }
  /** A session, as its own screen shows it. Its title is not here: it changes, and a computer knows a window by its spec. */
  | { kind: 'session'; sessionId: string }
  /** A session's command catalog (CommandsPanel 'window'): a pick types into that session. */
  | { kind: 'commands'; sessionId: string; runtime: string | null; type: string | null; title: string }
  /** The prompt improver on the text of a session's field: `draftId` names it, and the text itself is never here. */
  | { kind: 'prompt-improver'; sessionId: string; draftId: string; runtime: string }
  /** A file, or a comparison of two versions of one, as its own screen shows it: `params` are that screen's. */
  | { kind: PageKind; params: Record<string, string> }
  /** One repository's uncommitted changes (the Git Graph's Uncommitted Changes row, in a window of its own). */
  | { kind: 'git-changes'; projectId: string; folder: string };

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Whether a screen has what it needs: a file by its folder and its path or by where the computer's Files list it, commits by their hashes. */
const isWhole = (kind: PageKind, { path, listed, hashes }: Record<string, string>): boolean => kind === 'untitled' || !!(kind === 'compare' ? hashes : path || listed);

function projectSpec({ projectId, tab, session, file }: Record<string, unknown>): WindowSpec | null {
  if (!text(projectId) || !WINDOW_TABS.includes(tab as WindowTab)) return null;
  const { root, path } = (file ?? {}) as Record<string, unknown>;
  return { kind: 'project', projectId, tab: tab as WindowTab, ...(text(session) ? { session } : {}), ...(text(root) && text(path) ? { file: { root, path } } : {}) };
}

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
  const alone = ALONE.find((kind) => kind === spec.kind);
  if (alone) return { kind: alone };
  const page = PAGES.find((kind) => kind === spec.kind);
  if (page) {
    const params = spec.params && typeof spec.params === 'object' ? pageParams(spec.params as Record<string, string>) : {};
    return isWhole(page, params) ? { kind: page, params } : null;
  }
  if (spec.kind === 'web') {
    const url = inAppWebUrl(spec.url);
    return url ? { kind: 'web', url, title: typeof spec.title === 'string' ? spec.title.slice(0, 200) : '' } : null;
  }
  if (spec.kind === 'note' && typeof spec.projectId === 'string' && spec.projectId) return { kind: 'note', projectId: spec.projectId };
  if (spec.kind === 'session' && typeof spec.sessionId === 'string' && spec.sessionId) return { kind: 'session', sessionId: spec.sessionId };
  if (spec.kind === 'commands' && typeof spec.sessionId === 'string' && spec.sessionId) {
    const cut = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
    return { kind: 'commands', sessionId: spec.sessionId, runtime: cut(spec.runtime, 40) || null, type: cut(spec.type, 40) || null, title: cut(spec.title, 200) };
  }
  if (spec.kind === 'prompt-improver') {
    const { sessionId, draftId, runtime } = spec;
    return text(sessionId) && text(draftId) && text(runtime) ? { kind: 'prompt-improver', sessionId, draftId, runtime } : null;
  }
  if (spec.kind === 'git-changes' && typeof spec.projectId === 'string' && spec.projectId && typeof spec.folder === 'string' && spec.folder) {
    return { kind: 'git-changes', projectId: spec.projectId, folder: spec.folder };
  }
  return spec.kind === 'project' ? projectSpec(spec) : null;
}

const ALONE_TITLES: Readonly<Record<Alone, string>> = { stats: 'Stats', processes: 'Task Manager', notifications: 'Notifications', 'session-map': 'Session map', voice: 'Voice', sidebar: 'Sidebar' };
const isAlone = (spec: WindowSpec): spec is { kind: Alone } => (ALONE as readonly string[]).includes(spec.kind);

function pageTitle({ kind, params }: Extract<WindowSpec, { params: unknown }>): string {
  if (kind === 'untitled') return 'Untitled';
  if (kind === 'compare') return 'Compare';
  const name = basename(params.path || params.listed) || 'File';
  return kind === 'file' || kind === 'file-at-revision' ? name : `Changes · ${name}`;
}

/** A window's title (its caption in DeX, its name in Recents): the project and the tab, "Note", the session, the pull request, or the repository's changes. `name` is the project's or the session's. */
export function windowTitle(spec: WindowSpec, name?: string): string {
  if (spec.kind === 'session') return name || 'Session';
  if (isPage(spec)) return pageTitle(spec);
  if (isAlone(spec)) return ALONE_TITLES[spec.kind];
  if (spec.kind === 'web') return spec.title || 'Pull request';
  if (spec.kind === 'commands') return spec.title ? `Commands · ${spec.title}` : 'Commands';
  if (spec.kind === 'prompt-improver') return name ? `Improve prompt · ${name}` : 'Improve prompt';
  if (spec.kind === 'git-changes') return `Changes · ${basename(spec.folder) || spec.folder}`;
  if (spec.kind === 'note') return name ? `${name} · Note` : 'Note';
  const tab = PROJECT_TABS.find((t) => t.key === spec.tab)?.label ?? spec.tab;
  return name ? `${name} · ${tab}` : tab;
}
