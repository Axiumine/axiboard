// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The places of the app the voice goes to by a name of their own: the pages of
// Settings, the tabs of the project in front, the lists and the forms. Each is
// a harmless command (common/shortcuts/app-commands.ts), with how it is said in
// Italian and in English, without the article where one may be left out.

import type { AppCommand, ProjectTab, SettingsPage } from '../../common/shortcuts/app-commands';

export interface Place {
  /** As the user reads it. */
  label: string;
  command: AppCommand;
  said: readonly string[];
}

const place = (label: string, id: Extract<AppCommand, { kind: 'command' }>['id'], ...said: string[]): Place => ({ label, command: { kind: 'command', id }, said });

const OF_ITALIAN = ['di', 'del', 'dello', 'della', 'dei', 'degli', 'delle'];
/** A page of Settings, by what it is about: "impostazioni di Claude", "Claude settings", "the settings of Claude". */
const settings = (label: string, page: SettingsPage, ...about: string[]): Place => ({
  label: `Settings, ${label}`, command: { kind: 'settings', page },
  said: about.flatMap(name => [`impostazioni ${name}`, ...OF_ITALIAN.map(of => `impostazioni ${of} ${name}`), `${name} settings`, `settings of ${name}`, `settings for ${name}`]),
});

export const PLACES: readonly Place[] = [
  { label: 'Settings', command: { kind: 'settings' }, said: ['impostazioni', 'preferenze', 'impostazioni di Axiboard', 'impostazioni dell\'app', 'settings', 'preferences', 'app settings', 'Axiboard settings'] },
  settings('Application', 'application', 'generali', 'applicazione', 'general', 'application'),
  settings('Claude Code', 'claude', 'Claude', 'Claude Code'),
  settings('Notifications', 'notifications', 'notifiche', 'notification', 'notifications'),
  settings('Features', 'features', 'funzioni', 'funzionalità', 'features'),
  settings('Agents', 'agents', 'agenti', 'agent', 'agents'),
  settings('Voice', 'voice', 'voce', 'dettatura', 'microfono', 'voice', 'dictation', 'microphone'),
  settings('Editor', 'editor', 'editor'),
  settings('Node Knowledge', 'knowledge', 'node knowledge', 'knowledge'),
  settings('Prompt improver', 'improver', 'prompt improver'),
  settings('Installers', 'installers', 'installazioni', 'installers'),
  { label: 'Settings, Shortcuts', command: { kind: 'settings', page: 'shortcuts' }, said: ['scorciatoie', 'scorciatoie da tastiera', 'impostazioni delle scorciatoie', 'shortcuts', 'keyboard shortcuts', 'shortcut settings'] },
  place('Notifications', 'notifications', 'notifiche', 'mie notifiche', 'notifications', 'my notifications'),
  place('Session Overview', 'session-overview', 'panoramica delle sessioni', 'tutte le sessioni', 'session overview', 'all sessions', 'all the sessions'),
  place('Next session', 'next-session', 'sessione successiva', 'sessione seguente', 'prossima sessione', 'next session'),
  place('Previous session', 'previous-session', 'sessione precedente', 'sessione di prima', 'previous session'),
  place('Search', 'search', 'ricerca', 'search'),
  place('Command palette', 'command-palette', 'palette', 'palette dei comandi', 'command palette'),
  place('Task manager', 'task-manager', 'task manager', 'gestione dei task', 'gestore dei task'),
  place('New project', 'new-project', 'nuovo progetto', 'un nuovo progetto', 'new project', 'a new project'),
  place('New untitled file', 'new-untitled-file', 'nuovo file', 'un nuovo file', 'un file nuovo', 'new file', 'a new file'),
];

/** The tabs there is a name for: Mercurial's and the environment files' are reached from the others. */
export type SaidTab = Exclude<ProjectTab, 'hg' | 'env'>;
interface TabSaid {
  label: string;
  said: readonly string[];
  /** As it is said with a project after it, when that is another way: "impostazioni di Girasole". */
  saidOf?: readonly string[];
}

/** The tabs of a project's page, as they are said. A "file" alone may be any of them: that tab keeps its article. */
export const TABS: Readonly<Record<SaidTab, TabSaid>> = {
  overview: { label: 'Overview', said: ['panoramica', 'riepilogo', 'overview'] },
  session: { label: 'Sessions', said: ['sessioni', 'sessions'] },
  plan: { label: 'Plan', said: ['piano', 'plan'] },
  todos: { label: 'Todos', said: ['todo', 'todos', 'to do', 'to dos', 'cose da fare', 'lista delle cose da fare', 'to do list', 'todo list'] },
  files: { label: 'Files', said: ['i file', 'ai file', 'nei file', 'files'] },
  git: { label: 'Git', said: ['git'] },
  queue: { label: 'Queue', said: ['coda', 'coda dei merge', 'queue', 'merge queue'] },
  factory: { label: 'Factory', said: ['fabbrica', 'fabbrica del software', 'factory', 'software factory'] },
  activity: { label: 'Activity', said: ['attività', 'activity'] },
  knowledge: { label: 'Node Knowledge', said: ['node knowledge', 'knowledge'] },
  settings: { label: 'Settings', said: ['impostazioni del progetto', 'impostazioni di questo progetto', 'project settings', 'settings of this project'], saidOf: ['impostazioni', 'settings'] },
};
