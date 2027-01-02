// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screens a model may open: how each is called, and the words, in Italian
// and in English, by which a user asks for it. A model that opens one the user
// did not name may have taken one thing for another, and they are asked first
// (here.ts). app-commands.ts says again which commands are harmless.

import type { CommandId } from '../../../common/shortcuts/commands';
import { keysOf } from '../../../common/unknown-values';

interface ScreenWords {
  label: string;
  /** Without accents, the beginning of a word or of several: "impostazion" is any of its forms. */
  said: readonly string[];
}

const SCREENS = {
  'session-overview': { label: 'Session Overview', said: ['panoramic', 'overview', 'tutte le sessioni', 'all the sessions', 'all sessions', 'all my sessions'] },
  'previous-session': { label: 'Previous session', said: ['precedent', 'sessione di prima', 'previous', 'session before'] },
  'next-session': { label: 'Next session', said: ['prossim', 'successiv', 'seguent', 'next'] },
  // Not "a terminal", which is a new one.
  'chat-terminal': { label: 'Switch Chat and Terminal', said: ['chat', 'il terminale', 'al terminale', 'the terminal'] },
  messages: { label: 'View messages', said: ['messag'] },
  'project-overview': { label: 'Project Overview', said: ['panoramic', 'riepilog', 'overview'] },
  'project-sessions': { label: 'Project Sessions', said: ['session'] },
  'project-workboard': { label: 'Project Workboard', said: ['workboard', 'work board', 'lavagn'] },
  'project-plan': { label: 'Project Plan', said: ['pian', 'plan', 'fasi', 'phases'] },
  'project-todos': { label: 'Project Todos', said: ['todo', 'to do', 'cose da fare'] },
  'project-files': { label: 'Project Files', said: ['file'] },
  'project-git': { label: 'Project Git', said: ['git'] },
  'new-untitled-file': { label: 'New untitled file', said: ['nuovo file', 'file nuovo', 'new file', 'untitled', 'crea un file', 'create a file'] },
  'new-project': { label: 'New project', said: ['nuovo progetto', 'progetto nuovo', 'new project', 'crea un progetto', 'create a project'] },
  'new-schedule': { label: 'New scheduled task', said: ['pianific', 'programma', 'schedul'] },
  'command-palette': { label: 'Command palette', said: ['palette', 'comandi', 'commands'] },
  'toggle-sidebar': { label: 'Show or hide the sidebar', said: ['barra', 'sidebar', 'side bar'] },
  'tab-sessions': { label: 'Go to All sessions', said: ['session'] },
  'tab-projects': { label: 'Go to Projects', said: ['progett', 'project'] },
  'tab-agents': { label: 'Go to Agents', said: ['agent'] },
  'new-agent': { label: 'New agent', said: ['nuovo agente', 'agente nuovo', 'new agent', 'crea un agente', 'create an agent'] },
  'tab-plans': { label: 'Go to Plans', said: ['pian', 'plan'] },
  'tab-files': { label: 'Go to Files', said: ['file'] },
  'tab-stats': { label: 'Go to Stats', said: ['statistic', 'stats'] },
  search: { label: 'Search the sidebar', said: ['cerca', 'ricerca', 'search'] },
  notifications: { label: 'Notifications', said: ['notific', 'notification'] },
  'task-manager': { label: 'Task Manager', said: ['task manager', 'gestione dei task', 'gestore dei task', 'memoria', 'cpu', 'processor', 'risorse', 'memory', 'resources'] },
  settings: { label: 'Settings', said: ['impostazion', 'preferenz', 'setting', 'preference'] },
  back: { label: 'Back to the previous screen', said: ['indietro', 'di prima', 'precedent', 'back', 'previous'] },
} as const satisfies Partial<Record<CommandId, ScreenWords>>;
type Screen = keyof typeof SCREENS;
const SCREEN_NAMES = keysOf(SCREENS);

export { SCREEN_NAMES, SCREENS, type Screen };
