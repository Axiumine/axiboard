// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's commands of the app: Change theme…, Compact the database, Check for updates; View messages of the
// session in front, and Ask an agent from where there is no session.
import { DEFAULT_THEME_ID, DEFAULT_THEME_NAME, listAppThemes } from '@axiboard/shared/app-themes';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { titleOf } from '../../ui/commands';
import type { Dialogs, ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { LiveSessions } from '../../ui/live-sessions';
import type { Command } from '../../ui/palette-model';
import { sessionsOf } from '../../ui/sidebar-model';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';
import { compactNow } from '../database/actions';
import { saveGlobal } from '../settings/store';

const THEMES = [{ id: DEFAULT_THEME_ID, name: DEFAULT_THEME_NAME, category: 'builtin' }, ...listAppThemes()];

/** The theme, now and for the next starts, as Settings › Application sets it: the computer's, as the desktop's. */
async function changeTheme(link: Link, dialogs: Dialogs): Promise<void> {
  const choices = THEMES.map(({ id, name, category }) => ({ id, title: name, detail: category === 'builtin' ? 'Theme' : 'Community theme' }));
  const picked = await dialogs.pick({ title: 'Change theme', choices });
  if (picked !== null) await attempt(dialogs, () => saveGlobal(link, { appTheme: picked }));
}

async function compact(link: Link, dialogs: Dialogs): Promise<void> {
  const said = await compactNow({ link, dialogs });
  if (said !== null) dialogs.notice(said);
}

/** Looks for a new version, and shows where Settings says what was found. */
async function checkForUpdates(link: Link, dialogs: Dialogs, show: () => void): Promise<void> {
  if (await attempt(dialogs, () => link.request('updater-check'))) show();
}

interface Own extends Command {
  /** The remote method without which it is not offered. */
  readonly needs: RemoteMethod;
}

function useOwnCommands(): Own[] {
  const { link, dialogs, navigation } = useShell();
  const updates = (): void => navigation.open('settings.settings', { focusOn: { tab: 'application', row: 'update-version' } });
  return [
    { id: 'theme', label: 'Change theme…', group: 'App', needs: 'set-global-settings', run: () => void changeTheme(link, dialogs) },
    { id: 'compact', label: 'Compact the database', group: 'App', needs: 'compact-database', run: () => void compact(link, dialogs) },
    { id: 'check-updates', label: 'Check for updates', group: 'App', needs: 'updater-check', run: () => void checkForUpdates(link, dialogs, updates) },
  ];
}

export function useAppCommands(target: ViewTarget, data: LiveSessions): Command[] {
  const { link, navigation } = useShell();
  const own = useOwnCommands().filter(({ needs }) => link.has(needs));
  const session = sessionsOf(data).find((one) => one.sessionId === target.sessionId);
  const chat = session && session.type !== 'terminal' && link.has('read-session-entries');
  const messages = chat ? [{ id: 'messages', label: titleOf('messages'), group: `Session · ${sessionTitle(session)}`, run: () => navigation.open('sessions.chat', { sessionId: session.sessionId }) }] : [];
  // A session's own is in its menu (views/sessions/session-menu.ts).
  const asks = !target.sessionId && link.has('get-agents');
  const about = target.projectId ? { projectId: target.projectId } : {};
  const ask = asks ? [{ id: 'ask-agent', label: titleOf('ask-agent'), group: 'Agent', run: () => navigation.open('agents.ask', about) }] : [];
  return [...messages, ...ask, ...own];
}
